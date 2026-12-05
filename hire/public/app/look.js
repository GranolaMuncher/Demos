// A flat pixel-art portrait of a visitor's look, for the check-in dialog. SVG rects only, so it
// works without WebGL (the fallback) and costs nothing on a phone.
import { hex } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 16, H = 20;

function shade(n, k) {
  const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
  const b = Math.min(255, Math.round((n & 255) * k));
  return (r << 16) | (g << 8) | b;
}

export function lookPortrait(look) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'look-svg');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  drawLook(svg, look);
  return svg;
}

export function drawLook(svg, look = {}) {
  while (svg.firstChild) svg.firstChild.remove();
  const px = (x, y, w, h, color) => {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', w); r.setAttribute('height', h);
    r.setAttribute('fill', typeof color === 'number' ? hex(color) : color);
    svg.append(r);
  };
  const skin = look.skin ?? 0xe8b48f, hair = look.hair ?? 0x2a1d17, shirt = look.shirt ?? 0x5b8def;
  const pants = look.pants ?? 0x2e3a52, shoes = look.shoes ?? 0x2b2530, cap = look.capColor ?? 0xd23b3b;
  const ink = 0x2b2530;

  // floor shadow
  px(3, 19, 10, 1, 'rgba(43,37,48,0.18)');
  // shoes and legs
  px(4, 18, 3, 1, shoes); px(9, 18, 3, 1, shoes);
  px(5, 15, 2, 3, pants); px(9, 15, 2, 3, pants);
  px(5, 14, 6, 1, pants);
  // torso and arms
  px(4, 10, 8, 4, shirt);
  px(4, 13, 8, 1, shade(shirt, 0.82));
  px(2, 10, 2, 3, shade(shirt, 0.9)); px(12, 10, 2, 3, shade(shirt, 0.9));
  px(2, 13, 2, 1, skin); px(12, 13, 2, 1, skin);
  px(7, 10, 2, 1, shade(shirt, 0.75)); // collar
  // head
  px(3, 3, 10, 7, skin);
  px(3, 9, 10, 1, shade(skin, 0.88));
  px(2, 5, 1, 2, skin); px(13, 5, 1, 2, skin); // ears
  // eyes, blush, mouth
  px(5, 6, 1, 2, ink); px(10, 6, 1, 2, ink);
  px(4, 8, 1, 1, 0xf0a58f); px(11, 8, 1, 1, 0xf0a58f);
  px(7, 8, 2, 1, shade(skin, 0.7));
  if (look.glasses) {
    px(4, 5, 3, 1, ink); px(9, 5, 3, 1, ink); px(7, 6, 2, 1, ink);
    px(4, 6, 1, 2, ink); px(6, 6, 1, 2, ink); px(9, 6, 1, 2, ink); px(11, 6, 1, 2, ink);
    px(4, 8, 3, 0.5, ink); px(9, 8, 3, 0.5, ink);
  }
  // hair
  switch (look.hairStyle) {
    case 'bald':
      px(5, 3, 2, 1, shade(skin, 1.08));
      break;
    case 'cap':
      px(3, 1, 10, 3, cap); px(3, 4, 12, 1, shade(cap, 0.8)); px(7, 1, 2, 1, shade(cap, 1.15));
      px(3, 5, 1, 1, hair); px(12, 5, 1, 1, hair);
      break;
    case 'messy':
      px(3, 2, 10, 2, hair); px(2, 3, 2, 3, hair); px(12, 3, 2, 3, hair);
      px(4, 1, 2, 1, hair); px(8, 1, 3, 1, hair); px(6, 4, 3, 1, hair);
      break;
    default: // short
      px(3, 2, 10, 2, hair); px(3, 4, 1, 2, hair); px(12, 4, 1, 2, hair); px(4, 4, 2, 1, hair);
  }
}
