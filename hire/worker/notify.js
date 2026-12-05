// The emails that follow a stored submission. Shared by /api/submit (run under ctx.waitUntil) and
// the cron sweep that catches any good-fit submission whose instant notice never went out.
import { TIERS, formatTierLine } from '../public/shared/criteria.js';
import { getRecruiter, markSubmission } from './store.js';
import { sendEmail } from './email.js';
import { recruiterConfirm, nickInstant } from './templates.js';

export const INSTANT_TIERS = ['front_runner', 'contender'];

const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };

export const tierLine = (row) => formatTierLine(row.tier, parse(row.disqualifiers_json, []));

// Sends Nick the instant notice for a stored row and marks it notified. The outbox row is retried
// by cron if Resend hiccups, so once it is recorded the notice counts as handed off.
export async function notifyNick(env, row, now, recruiter) {
  if (!INSTANT_TIERS.includes(row.tier) || !env.NICK_EMAIL || !TIERS[row.tier]) return false;
  const who = recruiter === undefined ? await getRecruiter(env.DB, row.email) : recruiter;
  const result = { score: row.score, breakdown: parse(row.breakdown_json, {}), disqualifiers: parse(row.disqualifiers_json, []) };
  await sendEmail(env, {
    // submissions.message wins over the scored answers: it also holds a note left after The Verdict.
    to: env.NICK_EMAIL, ...nickInstant({ submission: row, answers: { ...parse(row.answers_json, {}), ...(row.message ? { message: row.message } : {}) }, result, recruiter: who, line: tierLine(row) }),
    kind: 'nick_instant', ref: row.id,
  });
  await markSubmission(env.DB, row.id, { nick_notified_at: now });
  return true;
}

// Everything that follows a fresh insert: the recruiter's confirmation, then Nick's instant notice.
export async function afterSubmit(env, row, now, recruiter) {
  try {
    await sendEmail(env, { to: row.email, ...recruiterConfirm({ firstName: row.first_name, tier: row.tier, line: tierLine(row) }), kind: 'recruiter_confirm', ref: row.id });
    await notifyNick(env, row, now, recruiter);
  } catch (e) {
    console.error('post-submit emails failed', e); // the cron sweep picks up an un-notified good fit
  }
}
