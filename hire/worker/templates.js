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
