// A small, plain word list. Matched as whole words after normalising leetspeak and repeated letters.
const WORDS = ['shit', 'fuck', 'cunt', 'bitch', 'bastard', 'slut', 'whore', 'dick', 'twat', 'wank', 'piss'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's' };
const squash = (w) => w.replace(/(.)\1+/g, '$1');
const BAD = new Set(WORDS.map(squash));

export function clean(text) {
  const raw = String(text ?? '').toLowerCase();
  if (/https?:|www\.|\.com\/|\.com\b/.test(raw)) return { ok: false };
  const norm = raw.replace(/[01345@$]/g, (c) => LEET[c]);
  const tokens = norm.split(/[^a-z]+/).filter(Boolean);
  return { ok: !tokens.some((t) => BAD.has(squash(t))) };
}
