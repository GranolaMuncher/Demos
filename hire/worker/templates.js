import { TIERS, STATIONS, DISQUALIFIER_LABELS } from '../public/shared/criteria.js';
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function codeEmail({ firstName, code }) {
  const name = String(firstName || '').trim() || 'there';
  const subject = `Your check-in code for Nick's office: ${code}`;
  const text = [
    `Hello ${name},`,
    '',
    'Your visitor badge has been prepared. It is a six-digit one, and it is waiting at the desk:',
    '',
    `    ${code}`,
    '',
    'It will keep for 15 minutes, after which it will quietly be put back in the drawer.',
    '',
    "If you didn't ask for this, no harm done. The badge will simply go unclaimed.",
    '',
    "Nick's Reception",
  ].join('\n');
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#1d1d1f">
<p>Hello ${escapeHtml(name)},</p>
<p>Your visitor badge has been prepared. It is a six-digit one, and it is waiting at the desk:</p>
<p style="font-size:32px;letter-spacing:6px;font-weight:700;background:#f4f1ea;padding:16px;text-align:center;border-radius:8px">${escapeHtml(code)}</p>
<p>It will keep for 15 minutes, after which it will quietly be put back in the drawer.</p>
<p style="color:#666">If you didn't ask for this, no harm done. The badge will simply go unclaimed.</p>
<p>Nick's Reception</p>
</div>`;
  return { subject, html, text };
}

const WRAP = (inner) => `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1d1d1f">${inner}</div>`;

export function recruiterConfirm({ firstName, tier, line }) {
  const t = TIERS[tier];
  const name = String(firstName || '').trim() || 'there';
  const subject = `Nick's office received your visit ${t.emoji}`;
  const text = [
    `Hello ${name},`,
    '',
    'Thank you for stopping by. Your visit has been logged, stamped and filed.',
    '',
    `${t.emoji} ${t.name}`,
    line,
    '',
    'The leaderboard drops tomorrow, and a note with how you landed will be waiting in your inbox.',
    '',
    "Nick's Reception",
  ].join('\n');
  const html = WRAP(`<p>Hello ${escapeHtml(name)},</p>
<p>Thank you for stopping by. Your visit has been logged, stamped and filed.</p>
<p style="font-size:20px;font-weight:700;margin-bottom:4px">${t.emoji} ${escapeHtml(t.name)}</p>
<p style="margin-top:0">${escapeHtml(line)}</p>
<p>The leaderboard drops tomorrow, and a note with how you landed will be waiting in your inbox.</p>
<p>Nick's Reception</p>`);
  return { subject, html, text };
}

const BREAKDOWN_LABELS = { comp: 'Comp', role: 'Role', scope: 'Scope', logistics: 'Logistics', culture: 'Culture' };

function answerLabel(field, value) {
  if (field.options) {
    const o = field.options.find((x) => x.value === value);
    if (o) return o.label;
  }
  return String(value);
}

export function nickInstant({ submission, answers, result, recruiter, line }) {
  const t = TIERS[submission.tier];
  const subject = `${t.emoji} ${t.name} · ${submission.hiring_company} · ${submission.role_title}`;
  const rows = [];
  for (const s of STATIONS) {
    for (const f of s.fields) {
      if (f.id === 'message' || answers[f.id] === undefined) continue;
      rows.push([s.name, f.label, answerLabel(f, answers[f.id])]);
    }
  }
  const message = answers.message || '(none)';
  const r = recruiter || {};
  const contact = [
    ['Name', `${r.first_name || submission.first_name || ''} ${r.last_name || ''}`.trim()],
    ['Email', submission.email], ['LinkedIn', r.linkedin || ''],
    ['Type', r.recruiter_type || ''], ['Agency', r.agency || ''],
  ].filter(([, v]) => v);
  const ADMIN = 'https://hire.nick.day/admin';
  const bd = Object.entries(result.breakdown).map(([k, v]) => [BREAKDOWN_LABELS[k] || k, v]);
  const dq = result.disqualifiers.map((d) => DISQUALIFIER_LABELS[d] || d);

  const text = [
    subject,
    `Score ${result.score}/100 · ${line}`,
    dq.length ? `Disqualifiers: ${dq.join(', ')}` : '',
    '',
    `Company: ${submission.hiring_company}${submission.confidential ? ' (confidential)' : ''}`,
    `Role: ${submission.role_title}`,
    submission.posting_url ? `Posting: ${submission.posting_url}` : '',
    '',
    'ANSWERS',
    ...rows.map(([s, l, v]) => `  [${s}] ${l}: ${v}`),
    '',
    'BREAKDOWN',
    ...bd.map(([k, v]) => `  ${k}: ${v}`),
    '',
    'MESSAGE',
    message,
    '',
    'RECRUITER',
    ...contact.map(([k, v]) => `  ${k}: ${v}`),
    '',
    `Admin: ${ADMIN}`,
  ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');

  const td = 'padding:4px 10px;border-bottom:1px solid #eee;vertical-align:top';
  const table = (list) => `<table style="border-collapse:collapse;font-size:14px">${list.map((row) =>
    `<tr>${row.map((c, i) => `<td style="${td}${i === 0 ? ';color:#666' : ''}">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`;
  const html = WRAP(`<h2 style="margin-bottom:4px">${escapeHtml(subject)}</h2>
<p style="margin-top:0"><b>Score ${escapeHtml(result.score)}/100</b> · ${escapeHtml(line)}</p>
${dq.length ? `<p>Disqualifiers: ${escapeHtml(dq.join(', '))}</p>` : ''}
<p>${escapeHtml(submission.hiring_company)}${submission.confidential ? ' (confidential)' : ''} · ${escapeHtml(submission.role_title)}${submission.posting_url ? `<br>${escapeHtml(submission.posting_url)}` : ''}</p>
<h3>Answers</h3>${table(rows)}
<h3>Breakdown</h3>${table(bd)}
<h3>Message</h3><p style="white-space:pre-wrap">${escapeHtml(message)}</p>
<h3>Recruiter</h3>${table(contact)}
<p><a href="${ADMIN}">${ADMIN}</a></p>`);
  return { subject, html, text };
}

// rank/of count roles in the running; recruiters counts the distinct people behind them.
export function day2({ firstName, rank, of, recruiters, top, ownId }) {
  const name = String(firstName || '').trim() || 'there';
  const ownTier = (top.find((r) => r.id === ownId) || {}).tier;
  const subject = `Your role is #${rank} of ${of} right now`;
  const people = recruiters ?? of;
  const from = `from ${people} recruiter${people === 1 ? '' : 's'} competing for Nick right now`;
  const gentle = {
    front_runner: "That is a very good place to be standing. Nick has noticed.",
    contender: "Respectable company up there. Nick is keeping an eye on things.",
    long_shot: "The board moves around a lot, and Nick appreciates the visit either way.",
  }[ownTier] || 'The board moves around a lot, and Nick appreciates the visit either way.';
  const rows = top.slice(0, 5);
  const own = top.find((r) => r.id === ownId);
  const ownOutside = own && !rows.some((r) => r.id === ownId);
  const lineText = (r, i) => `${r.rank ?? i + 1}. ${r.emoji} ${r.company_display}${r.id === ownId ? '  <- you' : ''}`;
  const text = [
    `Hello ${name},`,
    '',
    `Your role is #${rank} of ${of} in the running, ${from}.`,
    '',
    ...rows.map(lineText),
    ...(ownOutside ? ['...', lineText(own, rank - 1)] : []),
    '',
    gentle,
    '',
    "Nick's Reception",
  ].join('\n');
  const html = WRAP(`<p>Hello ${escapeHtml(name)},</p>
<p>Your role is <b>#${rank} of ${of}</b> in the running, ${from}.</p>
<ol style="list-style:none;padding:0;margin:0 0 12px">${rows.map((r) => `<li style="padding:4px 8px;${r.id === ownId ? 'background:#fff3c4;border-radius:6px;font-weight:700' : ''}">#${r.rank} ${r.emoji} ${escapeHtml(r.company_display)}${r.id === ownId ? ' (you)' : ''}</li>`).join('')}${ownOutside ? `<li style="padding:4px 8px;color:#999">...</li><li style="padding:4px 8px;background:#fff3c4;border-radius:6px;font-weight:700">#${own.rank} ${own.emoji} ${escapeHtml(own.company_display)} (you)</li>` : ''}</ol>
<p>${escapeHtml(gentle)}</p>
<p>Nick's Reception</p>`);
  return { subject, html, text };
}

export function nickDigest({ rows, now }) {
  const subject = `Digest: ${rows.length} long shot${rows.length === 1 ? '' : 's'} and not-this-times`;
  const item = (r) => {
    const t = TIERS[r.tier];
    const co = `${r.hiring_company}${r.confidential ? ' (confidential)' : ''}`;
    return { t, co, line: `${t.emoji} ${t.name} · ${co} · ${r.role_title || ''} · score ${r.score} · ${r.first_name || ''} <${r.email}>` };
  };
  // r.message is read when the digest runs, so a note left in the Mailroom after The Verdict rides along.
  const items = rows.map((r) => ({ ...item(r), message: r.message || '' }));
  const ADMIN = 'https://hire.nick.day/admin';
  const text = [subject, '', ...items.flatMap((i) => [`  ${i.line}`, ...(i.message ? [`    📮 ${i.message.replace(/\n/g, '\n       ')}`] : [])]), '', `Admin: ${ADMIN}`].join('\n');
  const html = WRAP(`<h2>${escapeHtml(subject)}</h2>
<ul>${items.map((i) => `<li>${escapeHtml(i.line)}${i.message ? `<div style="white-space:pre-wrap;color:#444;margin:4px 0 8px">📮 ${escapeHtml(i.message)}</div>` : ''}</li>`).join('')}</ul>
<p><a href="${ADMIN}">${ADMIN}</a></p>`);
  return { subject, html, text };
}

// A note left with Milo after The Verdict, for a submission Nick has already heard about.
// Like Nick's other emails, it shows the real company (marked if confidential).
export function lateNoteEmail({ submission, recruiter, message }) {
  const t = TIERS[submission.tier] || { emoji: '', name: submission.tier, stamp: '' };
  const r = recruiter || {};
  const first = String(r.first_name || submission.first_name || '').trim() || 'a recruiter';
  const co = `${submission.hiring_company}${submission.confidential ? ' (confidential)' : ''}`;
  const subject = `📮 Late note from ${first} (${co} — ${submission.role_title || ''})`;
  const tier = `${t.emoji} ${t.name}${t.stamp ? ` · ${t.stamp}` : ''}`;
  const who = `${`${r.first_name || submission.first_name || ''} ${r.last_name || ''}`.trim()} <${submission.email}>`;
  const ADMIN = 'https://hire.nick.day/admin';
  const text = [
    subject,
    '',
    `${first} stopped by the Mailroom after The Verdict and left this for you:`,
    '',
    message,
    '',
    `${tier} · ${co} · ${submission.role_title || ''}`,
    `From: ${who}`,
    '',
    `Admin: ${ADMIN}`,
  ].join('\n');
  const html = WRAP(`<h2 style="margin-bottom:4px">${escapeHtml(subject)}</h2>
<p>${escapeHtml(first)} stopped by the Mailroom after The Verdict and left this for you:</p>
<p style="white-space:pre-wrap;background:#f4f1ea;padding:12px 16px;border-radius:8px">${escapeHtml(message)}</p>
<p>${escapeHtml(tier)} · ${escapeHtml(co)} · ${escapeHtml(submission.role_title || '')}<br>From: ${escapeHtml(who)}</p>
<p><a href="${ADMIN}">${ADMIN}</a></p>`);
  return { subject, html, text };
}
