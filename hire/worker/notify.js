// The emails that follow a stored submission. Shared by /api/submit (run under ctx.waitUntil) and
// the cron sweep that catches any good-fit submission whose instant notice never went out.
import { TIERS, formatTierLine } from '../public/shared/criteria.js';
import { getRecruiter, claimForNick, releaseClaim } from './store.js';
import { sendEmail } from './email.js';
import { recruiterConfirm, nickInstant } from './templates.js';

export const INSTANT_TIERS = ['front_runner', 'contender'];

const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };

export const tierLine = (row) => formatTierLine(row.tier, parse(row.disqualifiers_json, []));

// Sends Nick the instant notice for a stored row. It claims the row first (nick_notified_at set where
// still NULL) and builds the email from the claimed, fresh row, so a late note landing during the send
// gets its own late_note email instead of being lost. Returns false if someone else already claimed it.
// sendEmail records the outbox row before the network call, so a failed send is retried by cron.
export async function notifyNick(env, stored, now, recruiter) {
  if (!INSTANT_TIERS.includes(stored.tier) || !env.NICK_EMAIL || !TIERS[stored.tier]) return false;
  const [row] = await claimForNick(env.DB, 'id=?', [stored.id], now);
  if (!row) return false;
  let queued;
  try {
    const who = recruiter === undefined ? await getRecruiter(env.DB, row.email) : recruiter;
    const result = { score: row.score, breakdown: parse(row.breakdown_json, {}), disqualifiers: parse(row.disqualifiers_json, []) };
    const sent = await sendEmail(env, {
      // submissions.message wins over the scored answers: it also holds a note left after The Verdict.
      to: env.NICK_EMAIL, ...nickInstant({ submission: row, answers: { ...parse(row.answers_json, {}), ...(row.message ? { message: row.message } : {}) }, result, recruiter: who, line: tierLine(row) }),
      kind: 'nick_instant', ref: row.id,
    });
    queued = sent.outboxId != null; // in the outbox: retryFailed handles a failed send
  } catch (e) {
    console.error('instant notice failed before queueing', e);
    queued = false;
  }
  if (!queued) {
    await releaseClaim(env.DB, [row.id], now); // the sweep tries again later
    return false;
  }
  return true;
}

// Everything that follows a fresh insert: the recruiter's confirmation, then Nick's instant notice.
export async function afterSubmit(env, row, now, recruiter) {
  try {
    await sendEmail(env, { to: row.email, ...recruiterConfirm({ firstName: row.first_name, tier: row.tier, line: tierLine(row) }), kind: 'recruiter_confirm', ref: row.id });
    await notifyNick(env, row, now, recruiter);
  } catch (e) {
    console.error('post-submit emails failed', e); // notifyNick releases its claim on failure, so the sweep retries
  }
}
