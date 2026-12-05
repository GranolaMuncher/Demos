// Reception: the check-in dialog (who you are + the role + Turnstile), the emailed code, the welcome,
// the role form for another role, and "Ready for The Verdict?".
import { h, speech, notice, busyButton, nextId, isTouch } from './dom.js';
import { lookPortrait, drawLook } from './look.js';
import { verdictView } from './verdict.js';
import { STATIONS } from '../shared/criteria.js';

const COLOR = '#e0a45a';
const WHO = 'Receptionist';
const PENDING_KEY = 'hire.pending';

const TYPES = [
  { value: 'agency', label: 'Agency' },
  { value: 'in_house', label: 'In-house' },
  { value: 'founder', label: 'Founder' },
];

// What has been typed so far, kept across steps (and the "send a new code" round trip).
const form = {
  first_name: '', last_name: '', email: '', linkedin: '', recruiter_type: '', agency: '',
  hiring_company: '', confidential: false, role_title: '', posting_url: '',
};

const session = () => { try { return globalThis.sessionStorage; } catch { return null; } };
export function pendingCheckin() {
  try { return JSON.parse(session()?.getItem(PENDING_KEY) || 'null'); } catch { return null; }
}
const setPending = (p) => { try { if (p) session()?.setItem(PENDING_KEY, JSON.stringify(p)); else session()?.removeItem(PENDING_KEY); } catch { /* ignore */ } };

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
const URL_RE = /^https?:\/\/\S+$/i;
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ field builders
function textField({ id, label, type = 'text', value = '', max, hint, autocomplete, inputmode, placeholder, optional }) {
  const inputId = nextId(id);
  const errId = `${inputId}-err`;
  const input = h('input', {
    id: inputId, name: id, type, value, maxlength: max, autocomplete, inputmode, placeholder,
    autocapitalize: type === 'email' || type === 'url' ? 'off' : null, spellcheck: type === 'text' ? null : 'false',
    'aria-describedby': errId,
  });
  const err = h('p', { class: 'fld-err', id: errId, role: 'alert', hidden: true });
  const el = h('div', { class: 'fld', dataset: { field: id } },
    h('label', { class: 'fld-label', for: inputId }, label, optional ? h('span', { class: 'fld-opt', text: ' optional' }) : null),
    hint ? h('p', { class: 'fld-hint', text: hint }) : null,
    input, err);
  return { el, input, setError: (t) => { err.textContent = t || ''; err.hidden = !t; input.toggleAttribute('aria-invalid', !!t); } };
}

function chipField({ id, legend, options, value, onPick }) {
  const errId = nextId(`${id}-err`);
  const err = h('p', { class: 'fld-err', id: errId, role: 'alert', hidden: true });
  const name = nextId(id);
  const inputs = options.map((o) => h('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange: () => onPick?.(o.value) }));
  const el = h('fieldset', { class: 'fld', dataset: { field: id }, 'aria-describedby': errId },
    h('legend', { class: 'fld-label', text: legend }),
    h('div', { class: 'chips' }, options.map((o, i) => h('label', { class: 'chip' }, inputs[i], h('span', { text: o.label })))),
    err);
  return {
    el,
    get value() { const i = inputs.findIndex((x) => x.checked); return i < 0 ? '' : options[i].value; },
    focus: () => inputs[0].focus(),
    setError: (t) => { err.textContent = t || ''; err.hidden = !t; },
  };
}

// ------------------------------------------------------------------ Turnstile
let tsLoad = null;
function loadTurnstile() {
  if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile);
  if (!tsLoad) {
    tsLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      const timer = setTimeout(() => reject(new Error('turnstile timeout')), 12000);
      s.onload = () => { clearTimeout(timer); globalThis.turnstile ? resolve(globalThis.turnstile) : reject(new Error('turnstile missing')); };
      s.onerror = () => { clearTimeout(timer); reject(new Error('turnstile blocked')); };
      document.head.append(s);
    }).catch((e) => { tsLoad = null; throw e; });
  }
  return tsLoad;
}

// The widget plus a hidden input[name=turnstile] holding the token. In dev (config.dev) a widget that
// can't load falls back to the token "dev-pass", which only a DEV=1 server accepts.
function turnstileBox(config) {
  const token = h('input', { type: 'hidden', name: 'turnstile', value: '' });
  const slot = h('div', { class: 'ts-slot' });
  const status = h('p', { class: 'fld-hint ts-status', hidden: true });
  const retry = h('button', { type: 'button', class: 'ui-btn ui-btn-ghost ui-btn-sm', text: 'Try the robot check again', hidden: true });
  const el = h('div', { class: 'fld ts' }, slot, status, retry, token);
  let widget = null;

  async function mount() {
    status.hidden = true; retry.hidden = true;
    const cfg = await config;
    try {
      if (!cfg.turnstileSitekey) throw new Error('no sitekey');
      const ts = await loadTurnstile();
      if (widget !== null) { try { ts.remove(widget); } catch { /* gone */ } }
      widget = ts.render(slot, {
        sitekey: cfg.turnstileSitekey,
        theme: 'light',
        size: 'flexible',
        callback: (t) => { token.value = t; },
        'expired-callback': () => { token.value = ''; },
        'error-callback': () => { token.value = cfg.dev ? 'dev-pass' : ''; },
      });
    } catch {
      if (cfg.dev) {
        token.value = 'dev-pass';
        status.textContent = 'Dev server: the robot check is skipped.';
        status.hidden = false;
      } else {
        status.textContent = "Our robot check didn't load. It happens! Give it another go?";
        status.hidden = false;
        retry.hidden = false;
      }
    }
  }
  retry.addEventListener('click', mount);
  mount();
  return {
    el,
    get token() { return token.value; },
    reset() {
      config.then((cfg) => {
        if (widget !== null && globalThis.turnstile) { token.value = ''; try { globalThis.turnstile.reset(widget); } catch { /* ignore */ } }
        else if (cfg.dev) token.value = 'dev-pass';
      });
    },
  };
}

// ------------------------------------------------------------------ role details (meta)
function roleFields(errors = {}) {
  const company = textField({ id: 'hiring_company', label: 'Hiring company', value: form.hiring_company, max: 80, autocomplete: 'organization' });
  const conf = h('input', { type: 'checkbox', checked: form.confidential, id: nextId('conf') });
  const confEl = h('div', { class: 'fld fld-check', dataset: { field: 'confidential' } },
    h('label', { class: 'check', for: conf.id }, conf,
      h('span', {}, h('b', { text: 'The client is confidential' }),
        h('small', { text: 'Other visitors will see "Stealth company". Nick still sees the name.' }))));
  const role = textField({ id: 'role_title', label: 'Role title', value: form.role_title, max: 100 });
  const posting = textField({ id: 'posting_url', label: 'Job posting link', optional: true, type: 'url', inputmode: 'url', value: form.posting_url, max: 300, placeholder: 'https://' });
  const parts = { hiring_company: company, role_title: role, posting_url: posting };
  for (const [k, v] of Object.entries(errors)) parts[k]?.setError(v);
  return {
    els: [company.el, confEl, role.el, posting.el],
    read() {
      form.hiring_company = tidy(company.input.value);
      form.confidential = conf.checked;
      form.role_title = tidy(role.input.value);
      form.posting_url = tidy(posting.input.value);
      return { hiring_company: form.hiring_company, confidential: form.confidential, role_title: form.role_title,
        ...(form.posting_url ? { posting_url: form.posting_url } : {}) };
    },
    validate() {
      const e = {};
      if (!form.hiring_company) e.hiring_company = 'Which company is hiring?';
      else if (form.hiring_company.length > 80) e.hiring_company = 'Please keep this to 80 characters or fewer.';
      if (!form.role_title) e.role_title = "What's the role called?";
      else if (form.role_title.length > 100) e.role_title = 'Please keep this to 100 characters or fewer.';
      if (form.posting_url && (!URL_RE.test(form.posting_url) || form.posting_url.length > 300)) e.posting_url = 'That should be a link starting with https://';
      for (const k of Object.keys(parts)) parts[k].setError(e[k]);
      return e;
    },
    setErrors(fields) { for (const [k, v] of Object.entries(fields || {})) parts[k]?.setError(roleCopy(k, v)); },
    focusFirst(e) { parts[Object.keys(e)[0]]?.input.focus(); },
  };
}
const roleCopy = (k, v) => ({ hiring_company: 'Which company is hiring? (80 characters max)', role_title: "What's the role called? (100 characters max)",
  posting_url: 'That should be a link starting with https://' }[k] || v);

// ------------------------------------------------------------------ step 1: check in
export function checkinView(ctx) {
  const pending = pendingCheckin();
  if (pending && ctx.flow.phase === 'visitor') return codeView(ctx, pending);

  const first = textField({ id: 'first_name', label: 'First name', value: form.first_name, max: 60, autocomplete: 'given-name' });
  const last = textField({ id: 'last_name', label: 'Last name', value: form.last_name, max: 60, autocomplete: 'family-name' });
  const email = textField({ id: 'email', label: 'Work email', type: 'email', inputmode: 'email', value: form.email, max: 254, autocomplete: 'email',
    hint: "We'll email you a 6-digit code. Nothing else until you confirm it." });
  const linkedin = textField({ id: 'linkedin', label: 'LinkedIn profile', type: 'url', inputmode: 'url', value: form.linkedin, max: 300, placeholder: 'linkedin.com/in/…' });
  const agency = textField({ id: 'agency', label: 'Agency name', value: form.agency, max: 80, autocomplete: 'organization' });
  agency.el.hidden = form.recruiter_type !== 'agency';
  const type = chipField({ id: 'recruiter_type', legend: "You're recruiting as…", options: TYPES, value: form.recruiter_type,
    onPick: (v) => { agency.el.hidden = v !== 'agency'; } });
  const role = roleFields();

  // avatar preview with reroll
  const portrait = lookPortrait(ctx.getLook());
  const reroll = h('button', { type: 'button', class: 'ui-btn ui-btn-sm', text: '🎲 New outfit',
    onclick: () => drawLook(portrait, ctx.reroll()) });
  const lookCard = h('div', { class: 'look' }, h('div', { class: 'look-frame' }, portrait),
    h('div', { class: 'look-side' }, h('p', { class: 'look-cap', text: 'Your visitor look' }),
      h('p', { class: 'fld-hint', text: "This is you walking around the office. Not feeling it? Reroll." }), reroll));

  const ts = turnstileBox(ctx.config);
  const msg = notice();
  const send = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: 'Send my code' });
  const run = busyButton(send, 'Sending…');
  const parts = { first_name: first, last_name: last, email, linkedin, agency, recruiter_type: type };

  const formEl = h('form', { class: 'form', novalidate: true },
    speech(WHO, "Hi there, welcome in! 👋 Let's get you a visitor pass. Who are you, and who's hiring?", COLOR),
    h('h3', { class: 'form-sec', text: 'About you' }),
    h('div', { class: 'row2' }, first.el, last.el),
    email.el, linkedin.el, type.el, agency.el,
    h('h3', { class: 'form-sec', text: 'About the role' }),
    ...role.els,
    lookCard,
    ts.el,
    msg.el,
    h('div', { class: 'form-actions' }, send));

  const sync = () => {
    form.first_name = first.input.value; form.last_name = last.input.value; form.email = email.input.value;
    form.linkedin = linkedin.input.value; form.recruiter_type = type.value; form.agency = agency.input.value;
    role.read();
  };
  formEl.addEventListener('input', sync);
  formEl.addEventListener('change', sync);

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      msg.hide();
      form.first_name = tidy(first.input.value);
      form.last_name = tidy(last.input.value);
      form.email = tidy(email.input.value).toLowerCase();
      form.linkedin = tidy(linkedin.input.value);
      form.recruiter_type = type.value;
      form.agency = tidy(agency.input.value);
      const meta = role.read();

      const errs = {};
      if (!form.first_name) errs.first_name = "What's your first name?";
      if (!form.last_name) errs.last_name = 'And your last name?';
      if (!EMAIL_RE.test(form.email)) errs.email = "That email doesn't look quite right.";
      if (!form.linkedin.toLowerCase().includes('linkedin.com/')) errs.linkedin = 'Please share your LinkedIn profile link.';
      if (!form.recruiter_type) errs.recruiter_type = 'Pick the one that fits best.';
      if (form.recruiter_type === 'agency' && !form.agency) errs.agency = 'Which agency are you with?';
      for (const [k, p] of Object.entries(parts)) p.setError(errs[k]);
      const roleErrs = role.validate();
      if (Object.keys(errs).length || Object.keys(roleErrs).length) {
        msg.show('A couple of things need a look. They are marked below.');
        const k = Object.keys(errs)[0];
        if (k) (parts[k].input || parts[k]).focus(); else role.focusFirst(roleErrs);
        return;
      }
      let token = ts.token;
      if (!token) { msg.show('One sec, the robot check is still thinking… Try again in a moment.'); return; }
      try {
        await ctx.api.checkinStart({
          first_name: form.first_name, last_name: form.last_name, email: form.email, linkedin: form.linkedin,
          recruiter_type: form.recruiter_type, agency: form.recruiter_type === 'agency' ? form.agency : undefined, turnstile: token,
        });
      } catch (e) {
        ts.reset();
        if (e.code === 'invalid' && e.fields) {
          for (const [k, p] of Object.entries(parts)) p.setError(e.fields[k] ? FIELD_COPY[k] : '');
          msg.show('A couple of things need a look. They are marked below.');
        } else msg.show(startErrorCopy(e));
        return;
      }
      const p = { email: form.email, first_name: form.first_name, meta };
      setPending(p);
      ctx.panel.show(codeView(ctx, p));
    });
  });

  return { kicker: 'Reception', title: 'Welcome to the office!', color: COLOR, body: formEl, focus: first.input };
}

const FIELD_COPY = {
  first_name: "What's your first name? (60 characters max)",
  last_name: 'And your last name? (60 characters max)',
  email: "That email doesn't look quite right.",
  linkedin: 'Please share your LinkedIn profile link.',
  recruiter_type: 'Pick the one that fits best.',
  agency: 'Which agency are you with? (80 characters max)',
};

function startErrorCopy(e) {
  switch (e.code) {
    case 'turnstile': return "The robot check didn't go through. Mind trying once more?";
    case 'turnstile_unavailable': return 'The robot checker is having a moment. Try again in a few seconds?';
    case 'slow_down': return 'Lots of codes lately! Give it a few minutes, then try again. ☕';
    case 'email_unavailable': return "Our mail cart got stuck on the way out, so no code was sent. Give it a minute, then tap Send my code again. 📮";
    case 'network': return e.message;
    default: return 'Something went sideways at the front desk. Mind trying again?';
  }
}

// ------------------------------------------------------------------ step 2: the code
function codeView(ctx, pending) {
  const code = textField({ id: 'code', label: 'Your 6-digit code', inputmode: 'numeric', autocomplete: 'one-time-code', max: 6, placeholder: '••••••' });
  code.input.classList.add('code-input');
  code.input.setAttribute('pattern', '[0-9]*');
  const msg = notice();
  const go = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: 'Check me in' });
  const run = busyButton(go, 'Checking…');
  const again = h('button', { type: 'button', class: 'link-btn', text: 'Send a new code, or use a different email',
    onclick: () => { setPending(null); ctx.panel.show(checkinView(ctx)); } });

  const f = h('form', { class: 'form', novalidate: true },
    speech(WHO, `Check your inbox! I've sent a 6-digit code to ${pending.email}. It's good for 15 minutes.`, COLOR),
    code.el, msg.el,
    h('div', { class: 'form-actions' }, go),
    h('p', { class: 'form-foot' }, again));

  f.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      const value = code.input.value.replace(/\D/g, '');
      if (value.length !== 6) { code.setError('The code is 6 digits.'); return; }
      code.setError('');
      msg.hide();
      let r;
      try {
        r = await ctx.api.checkinVerify(pending.email, value);
      } catch (err) {
        if (err.code === 'wrong_code') code.setError("Hmm, that code doesn't match. Mind checking it again?");
        else if (err.code === 'expired') { msg.show("That code has expired. Let's send you a fresh one."); }
        else msg.show(err.code === 'network' ? err.message : 'Something went sideways. Mind trying again?');
        return;
      }
      setPending(null);
      await finishCheckin(ctx, r.recruiter, pending.meta);
    });
  });
  return { kicker: 'Reception', title: 'One quick check', color: COLOR, body: f, focus: code.input };
}

// After the code: find their folder. A different open role gets a choice; a hiccup gets a retry.
async function finishCheckin(ctx, recruiter, meta) {
  let r;
  try {
    r = await ctx.flow.checkedIn({ recruiter, meta });
  } catch (err) {
    if (err.code === 'invalid' && err.fields) { ctx.panel.show(roleView(ctx, { errors: err.fields })); return; }
    ctx.panel.show(retryView(ctx, recruiter, meta));
    return;
  }
  if (r && r.conflict) { ctx.panel.show(choiceView(ctx, r.conflict)); return; }
  ctx.panel.show(welcomeView(ctx));
}

function retryView(ctx, recruiter, meta) {
  const again = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: 'Try again' });
  const run = busyButton(again, 'Looking…');
  again.addEventListener('click', () => run(() => finishCheckin(ctx, recruiter, meta)));
  const body = h('div', { class: 'form' },
    speech(WHO, "You're checked in! I just couldn't pull up your folder. The office wifi can be a little moody. Mind trying again?", COLOR),
    h('div', { class: 'form-actions' }, again));
  return { kicker: 'Reception', title: 'One moment…', color: COLOR, body, focus: again };
}

const roleName = (m) => `${m.role_title} at ${m.hiring_company}`;

// Their open draft is for a different role than the one just typed: carry on, or start the new one.
function choiceView(ctx, { current, typed }) {
  const msg = notice();
  const keep = h('button', { type: 'button', class: 'ui-btn', text: `Carry on with ${current.role_title}`,
    onclick: () => ctx.panel.show(welcomeView(ctx)) });
  const fresh = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: `Start ${typed.role_title} instead` });
  const run = busyButton(fresh, 'Starting…');
  fresh.addEventListener('click', () => run(async () => {
    msg.hide();
    try {
      await ctx.flow.startNewRole(typed);
    } catch (err) {
      msg.show(err.code === 'network' ? err.message : "That didn't save. Mind trying again?");
      return;
    }
    ctx.panel.show(welcomeView(ctx));
  }));
  const done = ctx.flow.doneStations.size;
  const body = h('div', { class: 'form' },
    speech(WHO, `Welcome back! You were partway through ${roleName(current)}${done ? ` (${done} ${done === 1 ? 'stop' : 'stops'} done)` : ''}. Shall we carry on with that one, or start ${roleName(typed)} as a fresh folder? Your other folder stays safe either way.`, COLOR),
    msg.el,
    h('div', { class: 'form-actions choice-actions' }, keep, fresh));
  return { kicker: 'Reception', title: 'Which role today?', color: COLOR, body, focus: keep };
}

// ------------------------------------------------------------------ step 3: welcome
function stopList(flow) {
  return h('ul', { class: 'stops' }, STATIONS.map((s) => h('li', { class: flow.doneStations.has(s.id) ? 'is-done' : '' },
    h('span', { class: 'stops-tick', 'aria-hidden': 'true', text: flow.doneStations.has(s.id) ? '✓' : '' }),
    h('b', { text: s.name }), h('span', { text: ` · ${s.host.split(' ')[0]}${s.optional ? ' (optional)' : ''}` }))));
}

function welcomeView(ctx) {
  const name = ctx.flow.recruiter?.first_name || 'friend';
  const go = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: "Let's go", onclick: () => ctx.done() });
  const how = isTouch() ? 'Tap a stop on your checklist, or tap a desk, and you\'ll walk right over.' : 'Walk up to a desk and press E, or click it.';
  const body = h('div', { class: 'form' },
    h('p', { class: 'big-line', text: `You're all checked in, ${name}!` }),
    speech(WHO, `Here's your visitor checklist: five stops around the office, in any order. ${ctx.mode === 'flat' ? 'They are just below.' : how} The Mailroom is optional. Come back to me when you're done for The Verdict!`, COLOR),
    stopList(ctx.flow),
    h('div', { class: 'form-actions' }, go));
  return { kicker: 'Reception', title: 'Visitor pass ready', color: COLOR, body, focus: go };
}

// ------------------------------------------------------------------ role details (no draft meta yet / another role)
export function roleView(ctx, { errors = {}, another = false } = {}) {
  if (another) { form.role_title = ''; form.posting_url = ''; } // same client is likely; a new role isn't
  const role = roleFields();
  role.setErrors(errors);
  const msg = notice();
  const save = h('button', { type: 'submit', class: 'ui-btn ui-btn-primary', text: 'Save the role' });
  const run = busyButton(save, 'Saving…');
  const f = h('form', { class: 'form', novalidate: true },
    speech(WHO, another ? "Another one? Lovely! Tell me about this role and you'll get a fresh checklist." : 'Before you head off, which role are we talking about?', COLOR),
    ...role.els, msg.el, h('div', { class: 'form-actions' }, save));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      const meta = role.read();
      const errs = role.validate();
      if (Object.keys(errs).length) { role.focusFirst(errs); return; }
      try {
        await ctx.flow.saveMeta(meta);
      } catch (err) {
        if (err.fields) role.setErrors(err.fields);
        msg.show(err.code === 'network' ? err.message : 'That did not save. Mind checking the fields and trying again?');
        return;
      }
      ctx.panel.show(welcomeView(ctx));
    });
  });
  return { kicker: 'Reception', title: another ? 'Another role' : 'About the role', color: COLOR, body: f };
}

// ------------------------------------------------------------------ checked in, stops left
export function helloView(ctx) {
  const left = ctx.flow.remaining.length;
  const name = ctx.flow.recruiter?.first_name;
  const ok = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: 'Back to it', onclick: () => ctx.done() });
  const body = h('div', { class: 'form' },
    speech(WHO, `${name ? `Hi again, ${name}! ` : 'Hi again! '}${left === 1 ? 'Just one stop to go.' : `${left} stops to go.`} Come back when they're all ticked off and we'll do The Verdict.`, COLOR),
    stopList(ctx.flow),
    h('div', { class: 'form-actions' }, ok));
  return { kicker: 'Reception', title: 'How it\'s going', color: COLOR, body, focus: ok };
}

// ------------------------------------------------------------------ all five done
export function readyView(ctx) {
  const flow = ctx.flow;
  const stamp = h('button', { type: 'button', class: 'ui-btn ui-btn-primary', text: 'Stamp it!', disabled: !flow.allDone });
  const later = ctx.mode === 'flat' ? null : h('button', { type: 'button', class: 'ui-btn ui-btn-ghost', text: 'Not yet', onclick: () => ctx.done() });
  const msg = notice();
  const run = busyButton(stamp, 'Reading your folder…');
  stamp.addEventListener('click', () => run(async () => {
    msg.hide();
    try {
      const v = await flow.submit();
      ctx.panel.show(verdictView(ctx, v, { fresh: true }));
    } catch (e) {
      if (e.code === 'incomplete') msg.show('Looks like a stop or two still needs a visit. Check your list!');
      else if (e.code === 'slow_down') msg.show("That's a lot of folders for one day! Try again tomorrow.");
      else msg.show(e.code === 'network' ? e.message : 'The stamp got stuck. Mind trying again?');
    }
  }));
  const mailNote = flow.doneStations.has('mailroom') ? null
    : h('p', { class: 'fld-hint', text: 'The Mailroom is optional. Milo is in the corner if you want to leave Nick a note first.' });
  const body = h('div', { class: 'form' },
    speech(WHO, flow.allDone ? 'All five stops done, nicely handled! I have your folder right here.' : 'Finish the five stops first, then we can do this bit.', COLOR),
    h('p', { class: 'big-line', text: 'Ready for The Verdict?' }),
    mailNote, msg.el,
    h('div', { class: 'form-actions' }, later, stamp));
  return { kicker: 'Reception', title: 'Your folder', color: COLOR, body, focus: stamp };
}
