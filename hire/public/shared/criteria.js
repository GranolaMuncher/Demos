// THE config: stations, fields, copy, weights, tiers. Shared by the Worker and the browser,
// so it must stay free of DOM and Worker APIs. Edit copy and numbers here.

export const LIMITS = {
  message: 1000,
  lane_other: 80,
  systems: 200,
  reports_to: 80,
  note: 140,
};

const yesNo = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

export const STATIONS = [
  {
    id: 'payroll',
    name: 'Payroll',
    host: 'Penny from Payroll',
    intro: "Hi there! I'm Penny. I keep the numbers tidy around here. Mind sharing how the package looks?",
    fields: [
      { id: 'base_min', type: 'int', min: 0, max: 5000000, label: 'Base salary, low end (USD)', prompt: "What's the bottom of the base salary range?" },
      { id: 'base_max', type: 'int', min: 0, max: 5000000, label: 'Base salary, high end (USD)', prompt: 'And the top of the range?' },
      { id: 'bonus_pct', type: 'int', min: 0, max: 100, label: 'Variable share of total pay (%)', prompt: 'Roughly how much of the total target pay is bonus or variable? 0 is perfectly fine.' },
      {
        id: 'equity', type: 'select', label: 'Equity', prompt: 'Is there any equity in the mix?',
        options: [
          { value: 'none', label: 'No equity' },
          { value: 'options', label: 'Stock options' },
          { value: 'rsu', label: 'RSUs' },
          { value: 'other', label: 'Something else' },
        ],
      },
      { id: 'health', type: 'bool', label: 'Health benefits', prompt: 'Does the role come with health benefits?', options: yesNo },
      {
        id: 'employment', type: 'select', label: 'Employment type', prompt: 'How would Nick be engaged?',
        options: [
          { value: 'fte', label: 'Full-time employee' },
          { value: 'c2h', label: 'Contract-to-hire' },
          { value: 'contract', label: 'Contract' },
        ],
      },
    ],
  },
  {
    id: 'architecture',
    name: 'Architecture desk',
    host: 'Arlo at the Architecture desk',
    intro: "Welcome to the drafting table! I'm Arlo. Let's sketch out what the work really looks like.",
    fields: [
      {
        id: 'lane', type: 'select', label: 'Closest lane', prompt: 'Which of these is closest to the role?',
        options: [
          { value: 'senior_revops', label: 'Senior RevOps' },
          { value: 'strategy_ops', label: 'Strategy & Operations (GTM or Post-Sales/CS)' },
          { value: 'ai_deployment', label: 'AI Deployment / Enablement Manager' },
          { value: 'ai_strategist', label: 'AI Strategist' },
          { value: 'head_revops', label: 'Head of RevOps / Business Systems' },
          { value: 'dept_lead', label: 'Creating or leading a department' },
          { value: 'other', label: 'Something else' },
        ],
      },
      { id: 'lane_other', type: 'text', max: LIMITS.lane_other, requiredWhen: { lane: 'other' }, label: 'Tell us more', prompt: "If it's something else, how would you describe it?" },
      { id: 'prod_code', type: 'bool', label: 'Production code', prompt: 'Would the role involve writing production code or reviewing production PRs?', options: yesNo },
      { id: 'live_coding', type: 'bool', label: 'Live-coding screen', prompt: 'Does the interview include a live-coding or LeetCode-style screen?', options: yesNo },
      { id: 'systems', type: 'text', max: LIMITS.systems, optional: true, label: 'Systems owned', prompt: "Which systems would this person own? (Optional, but I'd love to know!)" },
    ],
  },
  {
    id: 'corner',
    name: 'Corner office',
    host: 'Corinne in the Corner office',
    intro: "Come on in, have a seat. I'm Corinne. Let's talk about the shape of the job.",
    fields: [
      {
        id: 'scope', type: 'select', label: 'Scope', prompt: 'What best describes the mission?',
        options: [
          { value: 'zero_to_one', label: 'Building something from zero to one' },
          { value: 'transformation', label: 'A transformation of what exists' },
          { value: 'maintain', label: 'Maintaining an existing setup' },
        ],
      },
      { id: 'leads_team', type: 'bool', label: 'Builds or leads a team', prompt: 'Would the role build or lead a team or department?', options: yesNo },
      { id: 'reports_to', type: 'text', max: LIMITS.reports_to, optional: true, label: 'Reports to', prompt: 'Who would the role report to? (Optional)' },
    ],
  },
  {
    id: 'travel',
    name: 'Travel agency',
    host: 'Tilly at the Travel agency',
    intro: "Hello, traveller! I'm Tilly. Let's work out where and when the work happens.",
    fields: [
      {
        id: 'remote', type: 'select', label: 'Remote policy', prompt: 'Where would the work happen?',
        options: [
          { value: 'remote', label: 'Fully remote' },
          { value: 'hybrid', label: 'Hybrid' },
          { value: 'onsite', label: 'Onsite' },
        ],
      },
      { id: 'onsite_days', type: 'int', min: 0, max: 5, requiredWhen: { remote: 'hybrid' }, label: 'Days onsite per week', prompt: 'For hybrid, how many days a week in the office?' },
      {
        id: 'travel_pct', type: 'select', label: 'Travel', prompt: 'How much travel is expected?',
        options: [
          { value: 'none', label: 'None' },
          { value: 'lt10', label: 'Under 10%' },
          { value: '10_25', label: '10 to 25%' },
          { value: '25_50', label: '25 to 50%' },
          { value: 'gt50', label: 'More than 50%' },
        ],
      },
      { id: 'weekend', type: 'bool', label: 'Weekend or on-call coverage', prompt: 'Is there any weekend or on-call coverage?', options: yesNo },
      { id: 'quota', type: 'bool', label: 'Carries a quota', prompt: 'Is the role carrying a sales quota?', options: yesNo },
    ],
  },
  {
    id: 'culture',
    name: 'Culture lounge',
    host: 'Lou in the Culture lounge',
    intro: "Grab a beanbag! I'm Lou. Tell me about the team and how things get done.",
    fields: [
      {
        id: 'stage', type: 'select', label: 'Company stage', prompt: 'Where is the company on its journey?',
        options: [
          { value: 'seed', label: 'Seed' },
          { value: 'a_c', label: 'Series A to C' },
          { value: 'growth', label: 'High-growth, later stage' },
          { value: 'public', label: 'Public' },
          { value: 'enterprise', label: 'Enterprise' },
        ],
      },
      {
        id: 'degree', type: 'select', label: 'Degree', prompt: 'How does a degree factor in?',
        options: [
          { value: 'required', label: 'Required' },
          { value: 'preferred', label: 'Preferred' },
          { value: 'none', label: 'Not needed' },
        ],
      },
      {
        id: 'ai_posture', type: 'select', label: 'AI posture', prompt: "How would you describe the company's approach to AI?",
        options: [
          { value: 'native', label: 'AI-native' },
          { value: 'modernizing', label: 'Genuinely modernizing' },
          { value: 'early', label: 'Just getting started' },
          { value: 'none', label: 'Not a focus' },
        ],
      },
      { id: 'rounds', type: 'int', min: 1, max: 15, label: 'Interview rounds', prompt: 'How many interview rounds are there?' },
      { id: 'timeline_weeks', type: 'int', min: 1, max: 26, label: 'Timeline (weeks)', prompt: 'About how many weeks from first call to decision?' },
      { id: 'queue_work', type: 'bool', label: 'Reactive queue work', prompt: 'Is the work mostly reactive queue work, like deal desk, escalations or a BPO seat?', options: yesNo },
    ],
  },
  {
    id: 'mailroom',
    name: 'Mailroom',
    host: 'Milo in the Mailroom',
    optional: true,
    intro: "Last stop! I'm Milo. Anything else you'd like Nick to know? This part is optional and never scored.",
    fields: [
      { id: 'message', type: 'text', max: LIMITS.message, optional: true, long: true, label: 'A note for Nick', prompt: "Is there anything else you'd like Nick to know?" },
    ],
  },
];

// Starting points are tunable. See scoreAnswers() in score.js for where each is applied.
export const WEIGHTS = {
  comp: 30, role: 25, scope: 15, logistics: 20, culture: 10,
};

export const THRESHOLDS = {
  base_great: 175000,
  base_ok: 150000,
  front_runner: 80,
  contender: 60,
};

export const CORE_LANES = ['senior_revops', 'strategy_ops', 'ai_deployment', 'ai_strategist', 'head_revops', 'dept_lead'];

export const DISQUALIFIER_LABELS = {
  prod_code: 'production coding',
  live_coding: 'a live-coding screen',
  quota: 'a sales quota',
  queue_work: 'reactive queue work',
  contract: 'a contract seat',
  onsite: '5 days a week onsite',
  weekend: 'weekend coverage',
  travel: '50%+ travel',
  degree: 'a hard degree requirement',
};

export const TIERS = {
  front_runner: {
    emoji: '🔥', name: 'Front-runner', stamp: 'FAST-TRACKED',
    line: "This one's going straight to the top of Nick's pile. Thanks for coming in!",
  },
  contender: {
    emoji: '👀', name: 'Contender', stamp: 'UNDER REVIEW',
    line: 'Lots here Nick will like. He\'ll take a look and may have a question or two.',
  },
  long_shot: {
    emoji: '😬', name: 'Long shot', stamp: 'FILED',
    line: 'Thanks for stopping by! This might not be the closest fit, but Nick appreciates the visit.',
  },
  not_this_time: {
    emoji: '🌙', name: 'Not this time', stamp: 'NOT A MATCH',
    line: "Thanks for coming in! This one includes {disqualifier}, which isn't something Nick's looking for right now.",
  },
};

// Fills {disqualifier}: the first label, plus a tail when more than one tripped.
export function formatTierLine(tier, disqualifiers = []) {
  const line = TIERS[tier].line;
  if (!line.includes('{disqualifier}')) return line;
  const first = DISQUALIFIER_LABELS[disqualifiers[0]] ?? 'something';
  const tail = disqualifiers.length > 1 ? ' and a couple of other things' : '';
  return line.replace('{disqualifier}', first + tail);
}

function isActive(field, a) {
  if (!field.requiredWhen) return true;
  return Object.entries(field.requiredWhen).every(([k, v]) => a[k] === v);
}

function validateFields(stations, src) {
  const errors = {};
  const clean = {};
  for (const station of stations) {
    for (const f of station.fields) {
      const raw = Object.prototype.hasOwnProperty.call(src, f.id) ? src[f.id] : undefined;
      if (!isActive(f, src)) continue;
      const empty = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
      if (empty) {
        if (!f.optional) errors[f.id] = 'Please fill this one in.';
        continue;
      }
      if (f.type === 'bool') {
        if (typeof raw !== 'boolean') errors[f.id] = 'Please pick yes or no.';
        else clean[f.id] = raw;
      } else if (f.type === 'int') {
        if (typeof raw !== 'number' || !Number.isInteger(raw)) errors[f.id] = 'Please use a whole number.';
        else if (raw < f.min || raw > f.max) errors[f.id] = `Please use a number from ${f.min} to ${f.max}.`;
        else clean[f.id] = raw;
      } else if (f.type === 'select') {
        if (!f.options.some((o) => o.value === raw)) errors[f.id] = 'Please pick one of the options.';
        else clean[f.id] = raw;
      } else if (f.type === 'text') {
        if (typeof raw !== 'string') errors[f.id] = 'Please use text here.';
        else if (raw.trim().length > f.max) errors[f.id] = `Please keep this to ${f.max} characters or fewer.`;
        else clean[f.id] = raw.trim();
      }
    }
  }
  if (!errors.base_min && !errors.base_max && clean.base_min > clean.base_max) {
    errors.base_max = 'The top of the range should be at least the bottom.';
  }
  return { ok: Object.keys(errors).length === 0, errors, clean };
}

const notObject = (a) => !a || typeof a !== 'object' || Array.isArray(a);

// answers: flat object keyed by field id. Returns {ok, errors, clean}; clean holds only known,
// valid, trimmed values (fields whose condition is not active are dropped).
export function validateAnswers(answers) {
  if (notObject(answers)) return { ok: false, errors: { _: 'Answers should be an object.' }, clean: {} };
  return validateFields(STATIONS, answers);
}

// Validates one station's fields only (conditional fields belong to their own station).
export function validateStation(stationId, answers) {
  const station = STATIONS.find((s) => s.id === stationId);
  if (!station) return { ok: false, errors: { _: 'Unknown station.' }, clean: {} };
  if (notObject(answers)) return { ok: false, errors: { _: 'Answers should be an object.' }, clean: {} };
  return validateFields([station], answers);
}
