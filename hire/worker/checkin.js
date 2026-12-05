import { HttpError, json, readJson, requestNow, clientIp } from './http.js';
import { str, line } from './text.js';
import { hit, refund } from './ratelimit.js';
import { verifyTurnstile } from './turnstile.js';
import { signSession } from './session.js';
import { sendEmail } from './email.js';
import { codeEmail } from './templates.js';
import { upsertRecruiter, getRecruiter, saveCode, claimCodeAttempt, consumeCode, deleteCode } from './store.js';

const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
const TYPES = ['agency', 'in_house', 'founder'];
const CODE_TTL = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

export async function checkinStart(request, env) {
  const body = await readJson(request);
  const now = requestNow(request, env);
  const ip = clientIp(request);
  const email = normEmail(body.email);
  const first_name = line(body.first_name), last_name = line(body.last_name);
  const linkedin = str(body.linkedin), agency = line(body.agency);
  const recruiter_type = body.recruiter_type;

  const fields = {};
  if (!first_name || first_name.length > 60) fields.first_name = 'required, max 60 characters';
  if (!last_name || last_name.length > 60) fields.last_name = 'required, max 60 characters';
  if (!EMAIL_RE.test(email) || email.length > 254) fields.email = 'invalid email';
  if (!linkedin.includes('linkedin.com/') || linkedin.length > 300) fields.linkedin = 'must be a LinkedIn URL';
  if (!TYPES.includes(recruiter_type)) fields.recruiter_type = 'invalid';
  if (agency.length > 80) fields.agency = 'max 80 characters';
  if (recruiter_type === 'agency' && !agency) fields.agency = 'required for agencies';
  if (Object.keys(fields).length) {
    return json({ error: { code: 'invalid', message: 'Please check the highlighted fields', fields } }, 400);
  }

  if (!(await verifyTurnstile(env, body.turnstile, ip))) throw new HttpError(403, 'turnstile', 'Verification failed');

  const byEmail = await hit(env, `code:email:${email}`, 3, 15 * 60, now);
  const byIp = byEmail.allowed ? await hit(env, `code:ip:${ip}`, 10, 3600, now) : byEmail;
  if (!byEmail.allowed || !byIp.allowed) {
    const retryAfter = byEmail.allowed ? byIp.retryAfter : byEmail.retryAfter;
    return json({ error: { code: 'slow_down', message: 'Lots of codes lately, please wait a little' } }, 429, { 'retry-after': String(retryAfter) });
  }

  // The profile is held with the code and only applied once the email is confirmed.
  const profile = { first_name, last_name, linkedin, recruiter_type, agency: agency || null };
  const code = newCode();
  await saveCode(env.DB, email, await sha256Hex(code), now + CODE_TTL, JSON.stringify(profile));
  const sent = await sendEmail(env, { to: email, ...codeEmail({ firstName: first_name, code }), kind: 'code', ref: email });
  if (!sent.ok) {
    // Never claim a code went out when it did not. The cron never retries code emails (a late code is
    // a wrong code), so give back the rate-limit hits and let them try again.
    await refund(env, `code:email:${email}`);
    await refund(env, `code:ip:${ip}`);
    return json({ error: { code: 'email_unavailable', message: "The code email didn't make it out just now, please try again in a minute" } }, 503);
  }
  return json({ sent: true });
}

export async function checkinVerify(request, env) {
  const body = await readJson(request);
  const now = requestNow(request, env);
  const email = normEmail(body.email);
  const code = str(String(body.code ?? ''));
  const expired = () => new HttpError(410, 'expired', 'That code has expired, please ask for a new one');

  const row = email ? await claimCodeAttempt(env.DB, email, MAX_ATTEMPTS) : null;
  if (!row) throw expired();
  if (row.expires_at < now) {
    await deleteCode(env.DB, email);
    throw expired();
  }
  const ok = await consumeCode(env.DB, email, await sha256Hex(code));
  if (!ok || (await sha256Hex(code)) !== row.code_hash) throw new HttpError(401, 'wrong_code', 'That code does not match');
  if (ok.profile_json) {
    const p = JSON.parse(ok.profile_json);
    await upsertRecruiter(env.DB, { email, first_name: p.first_name, last_name: p.last_name, linkedin: p.linkedin,
      recruiter_type: p.recruiter_type, agency: p.agency ?? null }, now);
  }
  const r = await getRecruiter(env.DB, email);
  const token = await signSession(env, email, 30, now);
  return json({
    token,
    recruiter: r ? { first_name: r.first_name, last_name: r.last_name, linkedin: r.linkedin, recruiter_type: r.recruiter_type, agency: r.agency } : { first_name: '' },
  });
}
