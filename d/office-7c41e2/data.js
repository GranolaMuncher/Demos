// Shared data for the demo office. Labels are anonymised on purpose:
// no company names appear anywhere in the office itself.

// Grid: 3 columns x 2 rows of square cells. col 0..2 (west -> east), row 0..1 (south -> north).
export const CELL = 18;

export const PALETTE = {
  wall: 0xf1e6d2,
  wallTrim: 0xc9b393,
  wood: 0xb98a5e,
  woodDark: 0x8a6141,
  woodLight: 0xd9b48a,
  cream: 0xf6ecd9,
  sage: 0x9fb48f,
  leaf: 0x6f9a5b,
  leafDark: 0x4f7a43,
  terracotta: 0xc9714f,
  ink: 0x2b2530,
  metal: 0x8d8f98,
  screenOff: 0x1d2230,
  lampGlow: 0xffd9a0,
  night: 0x241d2b,
};

// Job-hunt scoreboard on the lobby whiteboard. Update these two numbers.
export const TALLY = { rejections: 12, interviews: 0 };

export const LOBBY = {
  id: 'lobby', name: 'Lobby', key: '0', col: 1, row: 0,
  floor: 0xc79f74, color: 0xe0a45a,
};

export const WINGS = [
  { id: 'revops', name: 'RevOps',            key: '1', col: 0, row: 1, floor: 0xa9b8cf, color: 0x5b8def },
  { id: 'sales',  name: 'Sales & GTM',       key: '2', col: 1, row: 1, floor: 0xd6b48e, color: 0xe2803f },
  { id: 'fde',    name: 'Forward Deployed',  key: '3', col: 2, row: 1, floor: 0xa7c29b, color: 0x4fa36b },
  { id: 'enable', name: 'AI Enablement',     key: '4', col: 0, row: 0, floor: 0xc8b2d6, color: 0x9a6bd1 },
  { id: 'ops',    name: 'Ops & Strategy',    key: '5', col: 2, row: 0, floor: 0xd9c08a, color: 0xd1a531 },
];

// Which cells connect with a doorway.
export const LINKS = [
  ['lobby', 'sales'], ['lobby', 'enable'], ['lobby', 'ops'],
  ['enable', 'revops'], ['ops', 'fde'],
  ['revops', 'sales'], ['sales', 'fde'],
];

const d = (slug, wing, label, blurb) => ({ slug, wing, label, blurb, url: `../${slug}/` });

export const DEMOS = [
  d('athena-c4585f',      'revops', 'RevOps command center',      'An AI-first revenue motion with a human in the loop'),
  d('b-stock-991946',     'revops', 'Marketplace RevOps hub',     'Forecast GMV, pay for the right behavior, automate the rest'),
  d('ethena-29ed95',      'revops', 'Pipeline review, automated', "Monday's pipeline review, done before anyone logs in"),
  d('gc-ai-a23b86',       'revops', 'Revenue engine model',       'One revenue model everyone agrees on'),
  d('backstory-18207b',   'revops', 'GTM metrics layer',          'One set of GTM numbers anyone can trust'),
  d('hyperbound-2plluw',  'revops', 'Inbound lead router',        'Every inbound lead scored and routed in seconds'),
  d('retell-ai-2c746c',   'revops', 'Deal desk',                  'A deal desk that answers in minutes, not days'),

  d('fin-e17cd9',         'sales',  'Sales operating system',     'The operating system behind a fast-growing AI sales team'),
  d('factory-8ff989',     'sales',  'Seller onboarding',          'From day one to first closed deal, on one page'),
  d('arcade-9aa436',      'sales',  'Self-serve to enterprise',   'Finding the self-serve teams ready for enterprise'),
  d('abridge-15052f',     'sales',  'Commercial workspace',       'Every AI suggestion shows its source'),

  d('brillio-9f71ce',     'fde',    'Embedded in a pharmacy help desk', 'From first shadow shift to a scale-or-stop decision'),
  d('eliza-6560af',       'fde',    'AI deployment hub',          'Contract and quote triage, from discovery to adoption'),
  d('forus-e3c0d4',       'fde',    'Patient access operations',  'Prescription to first dose: where AI acts, where people decide'),
  d('honeycomb-03c2ca',   'fde',    'AI workflows in production', 'AI workflows that still work on Tuesday morning'),

  d('planet-depos-1bebe6','enable', 'AI enablement program',      'Freeing every department from busywork, one pilot at a time'),
  d('workera-d86360',     'enable', 'AI fluency readout',         'From "are our people AI-ready?" to a decision'),
  d('edi-staffing-187a72','enable', 'AI for staffing teams',      'Place more people, faster, on a secure stack'),

  d('lawnstarter-015c83', 'ops',    'Service delivery build',     'From no owner to a running function'),
  d('netapp-087a5a',      'ops',    'Product org resource plan',  "Where the product org's people and money go"),
  d('sony-interactive-9a39d9', 'ops', 'Partner launch hub',       'Every partner launch, every initiative, one view'),
  d("distyl-40dbdf", "fde", "Embedded with claims adjusters", "From shadow shifts to a coverage brief adjusters trust"),
  d("ashby-8baf98", "ops", "Customer success operating model", "Retention, book sizes and playbooks for a CS team that's scaling"),
  d("seiu-1021-57302d", "ops", "Member data operations", "Clean member data, and every dues dollar reconciled"),
];
