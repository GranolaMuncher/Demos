// Palette shared with props.js (same cozy colours as the demo office).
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

export const TITLE = 'Built for Someone Else';

// The five sensory channels. Colours are used by the HUD and the floor rings.
export const CHANNELS = [
  { id: 'sound',  name: 'Sound',  color: '#e2803f', icon: 'SND' },
  { id: 'light',  name: 'Light',  color: '#e7c14a', icon: 'LUX' },
  { id: 'people', name: 'People', color: '#d0648a', icon: 'PPL' },
  { id: 'smell',  name: 'Smell',  color: '#7fae64', icon: 'SML' },
  { id: 'temp',   name: 'Cold',   color: '#6aaee6', icon: 'TMP' },
];

// Office footprint (world units). x: west -> east, z: north -> south.
export const BOUNDS = { minX: -20, maxX: 20, minZ: -14, maxZ: 14 };

// Rooms that shut the office out. Inside one, the world goes muffled and dim.
export const REFUGES = [
  { id: 'stairs',  name: 'Stairwell',      minX: -20, maxX: -14, minZ: -14, maxZ: -7,
    note: 'The stairwell is the quietest room in the building. Nobody designed it for this.' },
  { id: 'toilet',  name: 'Accessible toilet', minX: -20, maxX: -14, minZ: -3, maxZ: 3,
    note: 'Locked door. Extractor fan. Four minutes before someone knocks.' },
  { id: 'closet',  name: 'Supply closet',  minX: -20, maxX: -14, minZ: 8, maxZ: 14,
    note: 'Between the printer paper and the spare chairs. It smells of cardboard, which is fine.' },
];

export const RESOURCES = [
  { name: 'Therapy with Laury', url: 'https://www.therapywithlaury.com/', blurb: 'Online therapy in California for autistic and ADHD teens and adults, with a late-diagnosed AuDHD therapist.' },
  { name: 'Job Accommodation Network', url: 'https://askjan.org/', blurb: 'Free, practical guidance on workplace accommodations, including sensory ones.' },
  { name: 'Acas: Neurodiversity at work', url: 'https://www.acas.org.uk/neurodiversity', blurb: 'What employers can change, written for managers.' },
  { name: 'National Autistic Society: employment', url: 'https://www.autism.org.uk/advice-and-guidance/topics/employment', blurb: 'Advice for autistic people at work and the people who employ them.' },
  { name: 'Autistic Self Advocacy Network', url: 'https://autisticadvocacy.org/', blurb: 'Run by and for autistic people.' },
  { name: 'CHADD: ADHD in the workplace', url: 'https://chadd.org/for-adults/workplace-issues/', blurb: 'Workplace issues and accommodations for adults with ADHD.' },
];
