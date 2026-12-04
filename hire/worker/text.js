export const str = (v) => (typeof v === 'string' ? v.trim() : '');
// Single-line text: control chars and newlines become spaces, whitespace collapsed.
export const line = (v) => str(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
// Length in characters (code points), so an emoji counts once.
export const charLen = (s) => Array.from(s).length;
