// Shareable PNG card for one Fumble, drawn on a canvas in the browser.
import { svgURL, traits, C } from './fumble.js';

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

export const isAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());

export async function drawCard(canvas, address, joined) {
  await document.fonts.ready;
  const t = traits(address); const W = 1200, H = 1200;
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d');
  const g = c.createRadialGradient(600, 520, 60, 600, 600, 900);
  g.addColorStop(0, '#1f4b52'); g.addColorStop(1, C.ink);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(234,244,241,.08)';
  for (let x = 60; x < W; x += 120) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.moveTo(0, x); c.lineTo(W, x); c.stroke(); }
  c.drawImage(await load(svgURL(address, { size: 660 })), 270, 190, 660, 660);
  const mono = "'Martian Mono Variable', monospace", sans = "'Schibsted Grotesk Variable', sans-serif";
  c.fillStyle = '#8fadb0'; c.font = `400 26px ${mono}`;
  c.textAlign = 'left'; c.fillText('[THE FUMBLES]', 60, 90);
  c.textAlign = 'right'; c.fillText(joined ? `FUMBLE #${joined}` : 'NOT IN THE GRID', W - 60, 90);
  c.textAlign = 'center'; c.fillStyle = C.paper; c.font = `600 104px ${sans}`; c.fillText(t.name, 600, 975);
  c.fillStyle = C.amber; c.font = `400 30px ${mono}`; c.fillText(`${address.slice(0, 8)}…${address.slice(-6)}`.toUpperCase(), 600, 1040);
  c.fillStyle = '#8fadb0'; c.font = `500 36px ${sans}`; c.fillText("One of us is always wrong. All of us usually aren't.", 600, 1130);
}

export function download(canvas, address) {
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fumble-${address.slice(2, 8)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

/** Wire a lookup form: input -> character card -> download. getRows() returns holder rows or null. */
export function lookup(root, getRows) {
  const form = root.querySelector('form'), input = form.querySelector('input'), msg = root.querySelector('.msg');
  const out = root.querySelector('.card-out'), canvas = out.querySelector('canvas'), info = out.querySelector('.info'), dl = out.querySelector('button');
  let current = null;
  async function show(address) {
    const rows = await getRows().catch(() => null);
    const me = rows?.find((r) => r.address === address.toLowerCase());
    current = address;
    await drawCard(canvas, address, me?.joined);
    canvas.setAttribute('aria-label', `Card for ${traits(address).name}`);
    info.textContent = me
      ? `Holding ${me.balance.toLocaleString('en-US')} (${me.share.toFixed(2)}% of wallet supply). Number ${me.joined} in the grid.`
      : rows === null ? 'Live holder data did not load, so the grid number is missing. The character is still yours.' : 'This wallet is not in the grid. The character is still yours.';
    out.hidden = false;
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!isAddress(v)) { msg.textContent = 'Enter a wallet address: 0x followed by 40 characters.'; out.hidden = true; return; }
    msg.textContent = '';
    show(v);
  });
  dl.addEventListener('click', () => current && download(canvas, current));
  return { show: (a) => { input.value = a; show(a); } };
}
