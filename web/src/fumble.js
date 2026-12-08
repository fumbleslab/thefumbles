// The Fumble: one character per wallet, drawn in code. Same address, same Fumble, everywhere.
export const C = { ink: '#08161a', deep: '#0f2a30', paper: '#eaf4f1', amber: '#ffc24b', pink: '#ff5d8f', mint: '#7ee8c8' };

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const FIRST = ['Oops', 'Wonky', 'Dizzy', 'Sleepy', 'Bonk', 'Jitter', 'Noodle', 'Sideways', 'Static', 'Nearly', 'Wobbly', 'Muddle'];
const LAST = ['Pip', 'Bean', 'Dot', 'Moe', 'Zed', 'Gus', 'Lulu', 'Nib', 'Tofu', 'Biscuit', 'Mochi', 'Crumb'];
const BODIES = [
  'M60 16C89 16 104 37 104 62C104 90 86 102 60 102C34 102 16 90 16 62C16 37 31 16 60 16Z',
  'M60 22C84 22 108 44 106 70C104 94 84 102 60 102C36 102 16 94 14 70C12 44 36 22 60 22Z',
  'M58 12C82 12 94 32 97 56C100 82 90 103 60 103C30 103 20 84 23 58C26 32 36 12 58 12Z',
  'M62 18C90 14 106 34 102 60C98 78 108 100 70 102C36 104 14 96 18 68C22 42 34 22 62 18Z',
];
const SKINS = [['#ffd77a', '#f3a523'], ['#ffc24b', '#ee8b1f'], ['#ffe49a', '#f5b73a'], ['#ffb35c', '#ea6f2d']];
const WRONG = ['#ff8fb2', '#e83a74'];
export const ACCESSORIES = ['bandage', 'antenna', 'sprout', 'beanie', 'glasses', 'spoon', 'bare'];

export function traits(address) {
  const r = rng(hash(String(address).toLowerCase()));
  const pick = (n) => Math.floor(r() * n);
  return {
    name: `${FIRST[pick(FIRST.length)]} ${LAST[pick(LAST.length)]}`,
    body: pick(BODIES.length), skin: pick(SKINS.length), eyes: pick(4), mouth: pick(4),
    accessory: ACCESSORIES[pick(ACCESSORIES.length)], tilt: Math.round((r() - 0.5) * 14),
  };
}

let uid = 0;
/** SVG string. state: 'ok' | 'wrong' */
export function fumbleSVG(address, { state = 'ok', size = 120, title } = {}) {
  const t = traits(address); const id = `f${(uid = (uid + 1) % 1e9)}`;
  const [a, b] = state === 'wrong' ? WRONG : SKINS[t.skin];
  const I = C.ink;
  const eye = (x, y, rad, px, py) => `<circle cx="${x}" cy="${y}" r="${rad}" fill="#fff"/><circle cx="${x + px}" cy="${y + py}" r="${rad * 0.48}" fill="${I}"/><circle cx="${x + px - 1.4}" cy="${y + py - 1.6}" r="1.5" fill="#fff"/>`;
  const eyes = [
    eye(45, 55, 10, 3, 1) + eye(76, 55, 10, -3, 1),
    eye(44, 54, 12, 2, 2) + eye(75, 57, 8, 1, -1),
    eye(46, 56, 9, -2, -2) + eye(74, 53, 9, 2, 2),
    `<path d="M36 55q9 7 18 0" stroke="${I}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` + eye(76, 55, 10, -1, 0),
  ][t.eyes];
  const mouth = [
    `<path d="M48 77q6-6 12 0t12 0" stroke="${I}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
    `<ellipse cx="60" cy="78" rx="6" ry="7" fill="${I}"/>`,
    `<path d="M48 73q12 14 24 0z" fill="${I}"/><path d="M56 79q5 10 10-1z" fill="${C.pink}"/>`,
    `<path d="M50 80q10-8 20 0" stroke="${I}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
  ][t.mouth];
  const acc = {
    bandage: `<g transform="rotate(-24 83 36)"><rect x="70" y="31" width="27" height="11" rx="5" fill="#f7e3c4" stroke="${I}" stroke-width="2"/><path d="M81 34v5M86 34v5" stroke="${I}" stroke-width="1.6"/></g>`,
    antenna: `<path d="M60 20q-2-12 9-15" stroke="${I}" stroke-width="3" fill="none"/><circle cx="71" cy="5" r="5" fill="${C.mint}" stroke="${I}" stroke-width="2"/>`,
    sprout: `<path d="M60 20v-9" stroke="${I}" stroke-width="3"/><path d="M60 12q-14-12-18 1q10 8 18-1zM60 12q12-13 19-2q-9 9-19 2z" fill="${C.mint}" stroke="${I}" stroke-width="2"/>`,
    beanie: `<path d="M34 28q4-22 28-20t24 24q-26-12-52-4z" fill="#2f7f86" stroke="${I}" stroke-width="2.5"/><circle cx="62" cy="9" r="6" fill="${C.paper}" stroke="${I}" stroke-width="2"/>`,
    glasses: `<g fill="none" stroke="${I}" stroke-width="3"><circle cx="45" cy="55" r="14"/><circle cx="76" cy="55" r="14"/><path d="M59 54q2-3 3 0"/></g>`,
    spoon: `<g transform="rotate(32 100 78)"><ellipse cx="100" cy="60" rx="7" ry="10" fill="#cfdbe0" stroke="${I}" stroke-width="2"/><path d="M100 70v24" stroke="${I}" stroke-width="4" stroke-linecap="round"/></g>`,
    bare: '',
  }[t.accessory];
  const flip = state === 'wrong' ? 180 : t.tilt;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="${title || t.name}">
<defs><radialGradient id="${id}" cx="38%" cy="30%" r="78%"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs>
<g transform="rotate(${flip} 60 62)"><ellipse cx="44" cy="103" rx="11" ry="7" fill="${b}" stroke="${I}" stroke-width="2.5"/><ellipse cx="76" cy="103" rx="11" ry="7" fill="${b}" stroke="${I}" stroke-width="2.5"/>
<path d="${BODIES[t.body]}" fill="url(#${id})" stroke="${I}" stroke-width="3"/>
<ellipse cx="40" cy="36" rx="11" ry="6" fill="#fff" opacity=".35" transform="rotate(-32 40 36)"/>
<ellipse cx="33" cy="72" rx="6" ry="4" fill="${C.pink}" opacity=".45"/><ellipse cx="88" cy="72" rx="6" ry="4" fill="${C.pink}" opacity=".45"/>
${eyes}${mouth}${acc}</g></svg>`;
}

export const svgURL = (address, opts) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fumbleSVG(address, { size: 240, ...opts }))}`;
