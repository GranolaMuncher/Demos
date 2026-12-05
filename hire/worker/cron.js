import { rankedPool, recruiterCount } from './leaderboard.js';
import { markSubmission, claimForNick, releaseClaim } from './store.js';
import { sendEmail, deliverOutboxRow } from './email.js';
import { day2, nickDigest } from './templates.js';
import { notifyNick } from './notify.js';

const DAY = 24 * 3600 * 1000;
const MAX_ATTEMPTS = 5;
const OUTBOX_KEEP = 30 * DAY;
const CODE_TTL = 15 * 60 * 1000;

function localHour(now, tz) {
  const h = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(now));
  return Number(h) % 24;
}

async function sendDay2(env, now) {
  const { results: due } = await env.DB.prepare(
    `SELECT id, email, first_name FROM submissions
     WHERE tier != 'not_this_time' AND day2_sent_at IS NULL AND deleted_at IS NULL AND created_at <= ?`
  ).bind(now - DAY).all();
  if (!due.length) return 0;
  const pool = (await rankedPool(env, now)).map((p, i) => ({ ...p, rank: i + 1 }));
  const recruiters = await recruiterCount(env, now);
  let sent = 0;
  for (const s of due) {
    const mine = pool.find((p) => p.id === s.id);
    if (!mine) continue; // aged out of the pool; nothing meaningful to say
    const top = pool.slice(0, 5);
    if (!top.some((p) => p.id === s.id)) top.push(mine);
    // Strip scores: the template only ever sees rank, emoji and company_display.
    const view = top.map(({ id, rank, emoji, company_display, tier }) => ({ id, rank, emoji, company_display, tier }));
    const msg = day2({ firstName: s.first_name, rank: mine.rank, of: pool.length, recruiters, top: view, ownId: s.id });
    await sendEmail(env, { to: s.email, ...msg, kind: 'day2', ref: s.id });
    await markSubmission(env.DB, s.id, { day2_sent_at: now });
    sent++;
  }
  return sent;
}

// Safety net for "Nick hears about good fits right away": a Front-runner or Contender stored over
// 10 minutes ago that was never marked notified (the request was cut off before its emails ran)
// gets its instant notice now. If a notice for it already went out, the row is only marked.
const NOTIFY_GRACE = 10 * 60 * 1000;
async function sweepUnnotified(env, now) {
  if (!env.NICK_EMAIL) return 0;
  const { results: rows } = await env.DB.prepare(
    `SELECT * FROM submissions WHERE tier IN ('front_runner','contender') AND nick_notified_at IS NULL
     AND deleted_at IS NULL AND created_at <= ? AND created_at >= ? ORDER BY created_at LIMIT 50`
  ).bind(now - NOTIFY_GRACE, now - 30 * DAY).all();
  let sent = 0;
  for (const r of rows) {
    const done = await env.DB.prepare(
      `SELECT 1 FROM outbox WHERE kind='nick_instant' AND ref=? AND status IN ('sent','logged') LIMIT 1`
    ).bind(r.id).first();
    if (done) { await markSubmission(env.DB, r.id, { nick_notified_at: now }); continue; }
    if (await notifyNick(env, r, now)) sent++;
  }
  return sent;
}

async function sendDigest(env, now) {
  if (localHour(now, env.DIGEST_TZ || 'America/Los_Angeles') !== 18) return 0;
  // Claim first: a note posted while the email goes out sees a stamped row and mails itself.
  // sendEmail writes the outbox row before sending, so a failed send is retried by retryFailed.
  const rows = await claimForNick(env.DB, "tier IN ('long_shot','not_this_time')", [], now);
  if (!rows.length) return 0;
  let queued;
  try {
    const sent = await sendEmail(env, { to: env.NICK_EMAIL, ...nickDigest({ rows, now }), kind: 'nick_digest' });
    queued = sent.outboxId != null;
  } catch (e) {
    console.error('digest failed before queueing', e);
    queued = false;
  }
  if (!queued) {
    // Not even in the outbox: release the rows so the next 18:00 digest carries them.
    await releaseClaim(env.DB, rows.map((r) => r.id), now);
    return 0;
  }
  return rows.length;
}

// Code emails are never retried: by the time cron runs the code may have expired or been replaced,
// and /start already told the recruiter it failed (503) so they can ask again.
async function retryFailed(env) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM outbox WHERE status='failed' AND kind IS NOT 'code' AND attempts < ? ORDER BY id LIMIT 50`
  ).bind(MAX_ATTEMPTS).all();
  for (const row of results) await deliverOutboxRow(env, row);
  return results.length;
}

export async function runScheduled(env, now = Date.now()) {
  const out = { notified: 0, day2: 0, digest: 0, retried: 0 };
  const step = async (k, fn) => { try { out[k] = await fn(); } catch (e) { console.error(`cron ${k} failed`, e); } };
  await step('notified', () => sweepUnnotified(env, now));
  await step('day2', () => sendDay2(env, now));
  await step('digest', () => sendDigest(env, now));
  await step('retried', () => retryFailed(env));
  try {
    // Windows are at most a day long, so anything started 2+ days ago ended over a day ago.
    await env.DB.prepare('DELETE FROM rate_limits WHERE window_start <= ?').bind(now - 2 * DAY).run();
    // The outbox holds plaintext bodies (codes, answers, contact details): keep 30 days at most,
    // and drop code emails as soon as the code they carry has expired.
    await env.DB.prepare(`DELETE FROM outbox WHERE created_at < ? OR (kind = 'code' AND created_at < ?)`)
      .bind(now - OUTBOX_KEEP, now - CODE_TTL).run();
  } catch (e) { console.error('cron prune failed', e); }
  return out;
}
