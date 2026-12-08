// Fumble Check UI. The 17 inspector seats belong to the first 17 Fumbles in the holder grid.
import './checker.css';
import { fumbleSVG, svgURL, traits, C } from './fumble.js';
import { RULES, VERDICTS } from './rules.js';
import { isAddress, download } from './card.js';
import { onState, get, reduced, usd, utc, short } from './shared.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function checker(root, { remember = false } = {}) {
  root.innerHTML = `
    <form class="lookup" novalidate>
      <label class="sr" for="ca">Pons token address</label>
      <input id="ca" type="text" placeholder="Paste a Pons token address 0x…" autocomplete="off" spellcheck="false">
      <button class="btn solid" type="submit">Run the check</button>
    </form>
    <p class="msg" role="alert"></p>
    <div class="recent"></div>
    <div class="panel">
      <div class="verdict-row">
        <div aria-live="polite"><p class="hud ck-token">17 inspectors waiting</p><p class="ck-title">Give them a token.</p><p class="ck-line">Each Fumble checks one thing. The majority decides.</p></div>
        <div class="tally" hidden><span><b class="t-yes">0</b> fine</span><span><b class="t-no">0</b> flagged</span><span><b class="t-ab">0</b> abstained</span></div>
        <div class="ck-actions" hidden><button type="button" class="btn" data-card>Save card</button><button type="button" class="btn" data-link>Copy link</button></div>
      </div>
      <ol class="seats"></ol>
      <p class="hud seat-note">Seats 1–17 go to the first 17 Fumbles in the holder grid. Open seats are filled by house Fumbles.</p>
    </div>`;
  const form = root.querySelector('form'), input = form.querySelector('input'), submit = form.querySelector('button');
  const msg = root.querySelector('.msg'), list = root.querySelector('.seats'), panel = root.querySelector('.panel');
  const title = root.querySelector('.ck-title'), line = root.querySelector('.ck-line'), who = root.querySelector('.ck-token');
  const tally = root.querySelector('.tally'), actions = root.querySelector('.ck-actions'), recent = root.querySelector('.recent');
  let seats = RULES.map((_, i) => ({ seed: `seat-${i}`, holder: null }));
  let result = null, running = false;

  function draw(revealed = 17) {
    list.innerHTML = RULES.map((r, i) => {
      const c = result && i < revealed ? result.checks[i] : null;
      const s = seats[i];
      const seat = s.holder ? `Fumble #${s.holder}` : 'open seat';
      return `<li class="${c ? c.vote : running ? 'thinking' : 'idle'}" style="--i:${i}">
        ${fumbleSVG(s.seed, { size: 56, state: c?.vote === 'no' ? 'wrong' : 'ok' })}
        <div><p class="what">${r.label}</p><p class="found">${c ? esc(c.found) : r.group}</p></div>
        <span class="tag">${c ? { yes: 'fine', no: 'flag', abstain: 'abstain' }[c.vote] : ''}</span>
        <span class="seat">${seat}</span></li>`;
    }).join('');
  }

  // seat the real holders as soon as the grid has any
  let seated = '';
  onState(async (s) => {
    if (!s?.launched || s.holders.indexing || !s.holders.count) return;
    const key = String(Math.min(17, s.holders.count));
    if (key === seated) return;
    try {
      const { rows } = await get('/api/holders');
      seated = key;
      seats = RULES.map((_, i) => (rows[i] ? { seed: rows[i].address, holder: rows[i].joined } : { seed: `seat-${i}`, holder: null }));
      if (!running) draw();
    } catch { /* house Fumbles stay seated */ }
  });

  async function loadRecent() {
    try {
      const { rows } = await get('/api/recent');
      recent.innerHTML = rows.length
        ? `<span class="hud">Just checked</span>${rows.slice(0, 6).map((r) => `<button type="button" class="chip ${r.verdict}" data-ca="${r.address}">${esc(r.symbol)} <b>${r.yes}/${r.yes + r.no}</b></button>`).join('')}`
        : '';
    } catch { recent.innerHTML = ''; }
  }

  async function run(ca) {
    if (running) return;
    if (!isAddress(ca)) { msg.textContent = 'Enter a token address: 0x followed by 40 characters.'; return; }
    running = true; result = null; msg.textContent = '';
    submit.disabled = true; tally.hidden = actions.hidden = true; panel.dataset.verdict = '';
    who.textContent = short(ca); title.textContent = 'Checking…'; line.textContent = 'Reading the chain and Pons. A busy or older token takes longer.';
    draw();
    try {
      const r = await fetch(`/api/check?ca=${encodeURIComponent(ca.trim())}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
      result = data;
      if (!reduced) for (let i = 1; i <= 17; i++) { draw(i); await new Promise((res) => setTimeout(res, 70)); }
      draw();
      const v = VERDICTS[result.verdict];
      panel.dataset.verdict = result.verdict;
      who.textContent = `${result.token.symbol} · ${result.token.name} · mcap ${usd(result.token.marketCapUsd)} · ${utc(result.checkedAt)}`;
      title.textContent = v.title;
      line.textContent = `${v.line} This is a first look, not a safety guarantee or advice.`;
      for (const [cls, n] of [['yes', result.yes], ['no', result.no], ['ab', result.abstain]]) root.querySelector(`.t-${cls}`).textContent = n;
      tally.hidden = actions.hidden = false;
      if (remember) history.replaceState(null, '', `?ca=${result.token.address}#check`);
      loadRecent();
    } catch (e) {
      draw();
      who.textContent = short(ca); title.textContent = 'No verdict.'; line.textContent = '';
      msg.textContent = e instanceof TypeError ? 'The check server did not answer. Try again.' : e.message;
    } finally { running = false; submit.disabled = false; if (!result) draw(); }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); run(input.value.trim()); });
  recent.addEventListener('click', (e) => { const ca = e.target.closest('[data-ca]')?.dataset.ca; if (ca) { input.value = ca; run(ca); } });
  actions.addEventListener('click', async (e) => {
    if (!result) return;
    if (e.target.matches('[data-card]')) {
      const canvas = await checkCard(result, seats);
      download(canvas, result.token.address);
    }
    if (e.target.matches('[data-link]')) {
      const url = `${location.origin}/app/?ca=${result.token.address}#check`;
      try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copied'; } catch { msg.textContent = url; }
      setTimeout(() => { e.target.textContent = 'Copy link'; }, 1600);
    }
  });
  draw();
  loadRecent();
  return { run: (ca) => { input.value = ca; run(ca); } };
}

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

async function checkCard(result, seats) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 675;
  const c = canvas.getContext('2d');
  c.fillStyle = C.ink; c.fillRect(0, 0, 1200, 675);
  c.strokeStyle = 'rgba(234,244,241,.18)'; c.strokeRect(24, 24, 1152, 627);
  const mono = "'Martian Mono Variable', monospace", sans = "'Schibsted Grotesk Variable', sans-serif";
  c.fillStyle = '#8fadb0'; c.font = `400 20px ${mono}`;
  c.fillText('[FUMBLE CHECK]', 60, 80);
  c.fillText(`${result.token.symbol} · ${result.token.address.slice(0, 8)}…${result.token.address.slice(-6)}`.toUpperCase(), 60, 116);
  c.fillStyle = result.verdict === 'steady' ? C.amber : result.verdict === 'shaky' ? C.pink : C.paper;
  c.font = `700 96px ${sans}`; c.fillText(VERDICTS[result.verdict].title, 56, 230);
  c.fillStyle = C.paper; c.font = `500 30px ${sans}`;
  c.fillText(`${result.yes} fine · ${result.no} flagged · ${result.abstain} abstained`, 60, 290);
  const images = await Promise.all(result.checks.map((k, i) => load(svgURL(seats[i].seed, { state: k.vote === 'no' ? 'wrong' : 'ok', title: traits(seats[i].seed).name }))));
  images.forEach((img, i) => {
    const x = 60 + (i % 9) * 122 + (i >= 9 ? 61 : 0), y = i < 9 ? 340 : 460;
    c.globalAlpha = result.checks[i].vote === 'abstain' ? 0.3 : 1;
    c.drawImage(img, x, y, 108, 108);
    c.globalAlpha = 1;
  });
  c.fillStyle = '#8fadb0'; c.font = `400 17px ${mono}`;
  c.fillText(`CHECKED ${result.checkedAt.slice(0, 16).replace('T', ' ')} UTC · A FIRST LOOK, NOT ADVICE`, 60, 622);
  return canvas;
}
