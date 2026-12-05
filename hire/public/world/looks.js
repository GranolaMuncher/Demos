// Random visitor looks. Plain data and maths (no three.js), shared by the 3D avatar and the
// check-in preview, which also runs in the no-WebGL fallback.
// A curated palette for visitors. Nick's mustard hoodie is deliberately left out,
// and visitors never carry the mug (that's Nick's signature).
export const LOOK_SHIRTS = [0x5b8def, 0x4fa36b, 0xc9714f, 0x9a6bd1, 0x2f8f86, 0xd9536f, 0x3d4a6b, 0x8fb4d9];
export const LOOK_SKINS = [0xf3cfb3, 0xe8b48f, 0xc98e66, 0x9c6644, 0x6b4430];
export const LOOK_HAIR_STYLES = ['short', 'messy', 'bald', 'cap'];
const LOOK_HAIR = [0x2a1d17, 0x4a3122, 0x7a4b2a, 0xc98b4a, 0xe3c48a, 0x8a8a8a, 0x2b2530];
const LOOK_PANTS = [0x2e3a52, 0x3a3440, 0x5a4a3e, 0x6b7a5a, 0x40506e];
const LOOK_SHOES = [0xf3efe6, 0x2b2530, 0xc9714f, 0x8fb4d9, 0xe0a45a];
const LOOK_CAPS = [0x2f8f86, 0xd23b3b, 0x5b8def, 0xe0a45a, 0x2b2530];

export function randomLook(rand = Math.random) {
  const pick = (arr) => arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))];
  const look = {
    shirt: pick(LOOK_SHIRTS),
    skin: pick(LOOK_SKINS),
    hairStyle: pick(LOOK_HAIR_STYLES),
    hair: pick(LOOK_HAIR),
    pants: pick(LOOK_PANTS),
    shoes: pick(LOOK_SHOES),
    capColor: pick(LOOK_CAPS),
    glasses: rand() < 0.3,
    mug: false,
  };
  return look;
}

