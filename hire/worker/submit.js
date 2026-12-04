import { json, readJson, requestNow, clientIp, HttpError } from './http.js';
import { requireSession } from './session.js';
import { hit } from './ratelimit.js';
import { validateAnswers, TIERS, formatTierLine } from '../public/shared/criteria.js';
import { scoreAnswers } from '../public/shared/score.js';
import { getDraftById, getSubmissionByDraft, insertSubmission, getRecruiter, markSubmission } from './store.js';
import { sendEmail } from './email.js';
import { recruiterConfirm, nickInstant } from './templates.js';
import { UUID_RE, REQUIRED_STATIONS, readDraft } from './drafts.js';

const INSTANT_TIERS = ['front_runner', 'contender'];

function responseFor(row) {
  const t = TIERS[row.tier];
  return { submission_id: row.id, tier: row.tier, stamp: t.stamp, line: formatTierLine(row.tier, JSON.parse(row.disqualifiers_json || '[]')) };
}

export async function submit(request, env) {
  const now = requestNow(request, env);
  const email = await requireSession(request, env, now);
  const body = await readJson(request);
  const draftId = body && body.draft_id;
  if (typeof draftId !== 'string' || !UUID_RE.test(draftId)) throw new HttpError(400, 'invalid', 'draft_id must be a UUID');

  const rl = await hit(env, `submit:ip:${clientIp(request)}`, 10, 86400, now);
  if (!rl.allowed) return json({ error: { code: 'slow_down', message: 'That is a lot of submissions for one day' } }, 429, { 'retry-after': String(rl.retryAfter) });

  const draftRow = await getDraftById(env.DB, draftId);
  if (!draftRow) throw new HttpError(404, 'not_found', 'We could not find that draft');
  if (draftRow.email !== email) throw new HttpError(403, 'not_yours', 'That draft belongs to someone else');

  const already = await getSubmissionByDraft(env.DB, draftId);
  if (already) return json(responseFor(already));

  const d = readDraft(draftRow);
  const missing = REQUIRED_STATIONS.filter((id) => !d.done.includes(id));
  if (!d.meta) missing.push('meta');
  if (missing.length) return json({ error: { code: 'incomplete', message: 'A few stops are still to visit', missing } }, 409);

  const v = validateAnswers(d.answers);
  if (!v.ok) return json({ error: { code: 'invalid', message: 'Please check the highlighted fields', fields: v.errors } }, 400);
  const result = scoreAnswers(v.clean);

  const recruiter = await getRecruiter(env.DB, email);
  const row = {
    id: crypto.randomUUID(), draft_id: draftId, email, first_name: recruiter?.first_name ?? '',
    hiring_company: d.meta.hiring_company, confidential: d.meta.confidential ? 1 : 0, role_title: d.meta.role_title,
    posting_url: d.meta.posting_url ?? null, answers_json: JSON.stringify(v.clean), message: v.clean.message ?? null,
    score: result.score, breakdown_json: JSON.stringify(result.breakdown), tier: result.tier,
    disqualifiers_json: JSON.stringify(result.disqualifiers), created_at: now,
  };
  const { inserted } = await insertSubmission(env.DB, row);
  if (!inserted) {
    // A concurrent call won the insert (and sends the emails); answer with its row.
    return json(responseFor(await getSubmissionByDraft(env.DB, draftId)));
  }

  const res = responseFor(row);
  await sendEmail(env, { to: email, ...recruiterConfirm({ firstName: row.first_name, tier: row.tier, line: res.line }), kind: 'recruiter_confirm', ref: row.id });
  if (INSTANT_TIERS.includes(row.tier) && env.NICK_EMAIL) {
    await sendEmail(env, { to: env.NICK_EMAIL, ...nickInstant({ submission: row, answers: v.clean, result, recruiter, line: res.line }), kind: 'nick_instant', ref: row.id });
    // The outbox row is retried by cron if Resend hiccups, so the notice counts as handed off.
    await markSubmission(env.DB, row.id, { nick_notified_at: now });
  }
  return json(res);
}
