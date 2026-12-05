// Nick's private ranking page. Everything the API returns is user-supplied, so it only ever reaches the
// DOM through textContent / setAttribute on links that passed the checks below. Never innerHTML.
import { STATIONS, TIERS, WEIGHTS, DISQUALIFIER_LABELS } from '../shared/criteria.js';

const $ = (id) => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

// --- link safety ---------------------------------------------------------------------------------
const LINKEDIN = /^https:\/\/([a-z]+\.)?linkedin\.com\//i;
const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
export const safeLinkedin = (u) => typeof u === 'string' && LINKEDIN.test(u) && isHttps(u);
export const safePosting = (u) => typeof u === 'string' && isHttps(u);
const extLink = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
const linkOrText = (ok, value) => (value ? (ok(value) ? extLink(value, value) : document.createTextNode(value)) : '');

// --- formatting ----------------------------------------------------------------------------------
const TIER_ORDER = Object.keys(TIERS);
const FIELDS = new Map(STATIONS.flatMap((s) => s.fields.map((f) => [f.id, f])));
const usd = (n) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`);
const baseRange = (a) => (Number.isFinite(a.base_min) && Number.isFinite(a.base_max)
  ? `${usd(a.base_min)}–${usd(a.base_max)}` : '');
function answerLabel(f, v) {
  if (v === null || v === undefined || v === '') return '';
  const opt = f.options?.find((o) => o.value === v);
  if (opt) return opt.label;
  return typeof v === 'number' ? v.toLocaleString('en-US') : String(v);
}
const remoteOf = (a) => answerLabel(FIELDS.get('remote'), a.remote);
function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86400);
  return `${d} day${d > 1 ? 's' : ''} ago`;
}
const tierOf = (r) => TIERS[r.tier] || { emoji: '?', name: r.tier || 'unknown' };
const company = (r) => r.hiring_company || '';

// --- state ---------------------------------------------------------------------------------------
const state = { subs: [], notes: [], tiers: new Set(), dq: '', sort: { key: 'rank', dir: 1 }, open: new Set() };

const COLUMNS = [
  { key: 'rank', label: 'Rank', val: (r) => r.rank },
  { key: 'tier', label: 'Tier', val: (r) => TIER_ORDER.indexOf(r.tier) },
  { key: 'score', label: 'Score', val: (r) => r.score },
  { key: 'company', label: 'Company', val: (r) => company(r).toLowerCase() },
  { key: 'role', label: 'Role', val: (r) => (r.role_title || '').toLowerCase() },
  { key: 'base', label: 'Base range', val: (r) => r.answers.base_max ?? null },
  { key: 'remote', label: 'Remote', val: (r) => remoteOf(r.answers).toLowerCase() },
  { key: 'submitted', label: 'Submitted', val: (r) => r.created_at },
  { key: 'day2', label: 'Day 2', val: (r) => (r.day2_sent ? 1 : 0) },
];

function sorted(rows) {
  const col = COLUMNS.find((c) => c.key === state.sort.key);
  const { dir } = state.sort;
  return [...rows].sort((a, b) => {
    const x = col.val(a); const y = col.val(b);
    // Empty values always sink to the bottom, whichever way we sort.
    if (x == null || x === '') return (y == null || y === '') ? b.created_at - a.created_at : 1;
    if (y == null || y === '') return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * dir || b.created_at - a.created_at;
  });
}
const visible = () => state.subs.filter((r) => (!state.tiers.size || state.tiers.has(r.tier))
  && (!state.dq || r.disqualifiers.includes(state.dq)));

// --- rendering: submissions ----------------------------------------------------------------------
function renderHead() {
  const tr = h('tr');
  for (const c of COLUMNS) {
    const active = state.sort.key === c.key;
    tr.append(h('th', { scope: 'col', 'aria-sort': active ? (state.sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
      h('button', { type: 'button', text: c.label, onclick: () => {
        state.sort = { key: c.key, dir: active ? -state.sort.dir : 1 };
        render();
      } })));
  }
  $('subs').tHead.replaceChildren(tr);
}

function renderChips() {
  const counts = {};
  for (const r of state.subs) counts[r.tier] = (counts[r.tier] || 0) + 1;
  $('chips').replaceChildren(...TIER_ORDER.map((t) => h('button', {
    type: 'button', class: 'chip', 'data-tier': t, 'aria-pressed': String(state.tiers.has(t)),
    text: `${TIERS[t].emoji} ${TIERS[t].name} (${counts[t] || 0})`,
    onclick: () => { state.tiers.has(t) ? state.tiers.delete(t) : state.tiers.add(t); render(); },
  })));
}

function renderDq() {
  const sel = $('dq');
  sel.replaceChildren(h('option', { value: '', text: 'Any' }),
    ...Object.entries(DISQUALIFIER_LABELS).map(([id, label]) => h('option', { value: id, text: label })));
  sel.value = state.dq;
}

function breakdownBars(r) {
  const wrap = h('div');
  for (const [k, max] of Object.entries(WEIGHTS)) {
    const v = Number(r.breakdown[k]) || 0;
    wrap.append(h('div', { class: 'bar' },
      h('span', { text: k }),
      h('div', { class: 'track', role: 'img', 'aria-label': `${k} ${v} of ${max}` },
        h('div', { class: 'fill', style: `width:${Math.max(0, Math.min(100, (v / max) * 100))}%` })),
      h('span', { class: 'muted', text: `${v} / ${max}` })));
  }
  return wrap;
}

function answerBlocks(r) {
  const out = [];
  for (const s of STATIONS) {
    const dl = h('dl');
    for (const f of s.fields) {
      if (f.id === 'message') continue;
      const text = answerLabel(f, r.answers[f.id]);
      if (text === '') continue;
      dl.append(h('dt', { text: f.label }), h('dd', { text }));
    }
    if (dl.children.length) out.push(h('div', {}, h('h3', { text: s.name }), dl));
  }
  return out;
}

function detailRow(r) {
  const t = tierOf(r);
  const who = h('dl');
  const add = (label, node) => { if (node !== '' && node != null) who.append(h('dt', { text: label }), h('dd', {}, node)); };
  add('Name', [r.first_name, r.last_name].filter(Boolean).join(' '));
  add('Email', r.email ? h('a', { href: `mailto:${r.email}`, text: r.email }) : '');
  add('LinkedIn', linkOrText(safeLinkedin, r.linkedin));
  add('Posting', linkOrText(safePosting, r.posting_url));
  add('Submitted', new Date(r.created_at).toLocaleString());
  const dqs = r.disqualifiers.map((d) => DISQUALIFIER_LABELS[d] || d);
  add('Disqualifiers', dqs.join(', '));

  const right = h('div', {},
    h('h3', { text: `Score ${r.score} · ${t.emoji} ${t.name}` }), breakdownBars(r),
    h('h3', { text: 'Message' }),
    r.message ? h('div', { class: 'msg', text: r.message }) : h('div', { class: 'muted', text: 'No message.' }),
    h('div', { class: 'actions' }, h('button', {
      type: 'button', class: 'btn danger', text: 'Delete', onclick: () => deleteSubmission(r),
    })));
  return h('tr', { class: 'detail', 'data-detail': r.id },
    h('td', { colspan: COLUMNS.length }, h('div', { class: 'grid' },
      h('div', {}, h('h3', { text: 'Recruiter' }), who, answerBlocks(r)), right)));
}

function toggle(id) {
  state.open.has(id) ? state.open.delete(id) : state.open.add(id);
  renderRows();
}

function renderRows() {
  const rows = sorted(visible());
  const body = $('subs').tBodies[0];
  body.replaceChildren();
  for (const r of rows) {
    const t = tierOf(r);
    const open = state.open.has(r.id);
    const base = baseRange(r.answers);
    body.append(h('tr', {
      class: 'row', tabindex: '0', 'data-id': r.id, 'aria-expanded': String(open),
      onclick: () => toggle(r.id),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(r.id); } },
    },
      h('td', { class: 'num', text: r.rank == null ? '–' : String(r.rank) }),
      h('td', { text: `${t.emoji} ${t.name}` }),
      h('td', { class: 'num', text: String(r.score) }),
      h('td', {}, company(r), r.confidential ? h('span', { class: 'tag', text: ' (confidential)' }) : ''),
      h('td', { text: r.role_title || '' }),
      h('td', { text: base }),
      h('td', { text: remoteOf(r.answers) }),
      h('td', { title: new Date(r.created_at).toLocaleString(), text: ago(r.created_at) }),
      h('td', { text: r.day2_sent ? '✓' : '' })));
    if (open) body.append(detailRow(r));
  }
  const empty = $('empty');
  empty.hidden = rows.length > 0;
  $('subs').hidden = rows.length === 0;
  if (!rows.length) {
    empty.textContent = state.subs.length
      ? 'No submissions match these filters.'
      : 'No submissions yet. The office is quiet, so check back after the next recruiter drops by.';
  }
  const ranked = state.subs.filter((r) => r.rank != null).length;
  $('summary').textContent = `${state.subs.length} submission${state.subs.length === 1 ? '' : 's'} · ${ranked} ranked · showing ${rows.length}`;
}

function render() { renderHead(); renderChips(); renderRows(); }

// --- notes ---------------------------------------------------------------------------------------
function renderNotes() {
  $('notes').tHead.replaceChildren(h('tr', {}, ...['Name', 'Company', 'Note', 'Tier', 'Email', 'Pinned', ''].map((l) => h('th', { scope: 'col' }, h('span', { style: 'display:block;padding:9px 10px', text: l })))));
  const body = $('notes').tBodies[0];
  body.replaceChildren(...state.notes.map((n) => h('tr', { 'data-note': n.noteId },
    h('td', { text: n.first_name || '' }),
    h('td', { text: n.company || '' }),
    h('td', { class: 'note-text', text: n.text || '' }),
    h('td', { text: n.show_tier && TIERS[n.tier] ? `${TIERS[n.tier].emoji} ${TIERS[n.tier].name}` : '' }),
    h('td', {}, n.email ? h('a', { href: `mailto:${n.email}`, text: n.email }) : ''),
    h('td', { text: ago(n.updated_at || n.created_at) }),
    h('td', {}, h('button', { type: 'button', class: 'btn danger', text: 'Delete', onclick: () => deleteNote(n) })))));
  $('notes-empty').hidden = state.notes.length > 0;
  $('notes').hidden = state.notes.length === 0;
}

// --- data ----------------------------------------------------------------------------------------
function showError(msg) { const e = $('error'); e.hidden = !msg; e.textContent = msg || ''; }

async function api(path, opts) {
  const res = await fetch(path, { credentials: 'same-origin', ...opts });
  if (!res.ok) throw new Error(`${opts?.method || 'GET'} ${path} failed (${res.status})`);
  return res;
}

async function load() {
  try {
    const [s, n] = await Promise.all([api('/api/admin/submissions'), api('/api/admin/notes')]);
    state.subs = (await s.json()).submissions;
    state.notes = (await n.json()).notes;
    showError('');
  } catch (e) {
    showError(`Could not load the ledger: ${e.message}`);
  }
  render();
  renderNotes();
}

async function deleteSubmission(r) {
  if (!confirm(`Delete the submission from ${r.first_name || 'this recruiter'} at ${company(r) || 'this company'}? This removes it from the ranking.`)) return;
  try { await api(`/api/admin/submissions/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); } catch (e) { showError(e.message); return; }
  state.open.delete(r.id);
  await load();
}

async function deleteNote(n) {
  if (!confirm(`Take down the note from ${n.first_name || 'this recruiter'}? It disappears from the board for everyone.`)) return;
  try { await api(`/api/admin/notes/${encodeURIComponent(n.noteId)}`, { method: 'DELETE' }); } catch (e) { showError(e.message); return; }
  await load();
}

// --- wiring --------------------------------------------------------------------------------------
function selectTab(name) {
  const subs = name === 'subs';
  $('tab-subs').setAttribute('aria-selected', String(subs));
  $('tab-notes').setAttribute('aria-selected', String(!subs));
  $('panel-subs').hidden = !subs;
  $('panel-notes').hidden = subs;
}
$('tab-subs').addEventListener('click', () => selectTab('subs'));
$('tab-notes').addEventListener('click', () => selectTab('notes'));
$('dq').addEventListener('change', (e) => { state.dq = e.target.value; renderRows(); });
$('refresh').addEventListener('click', load);
renderDq();
load();
