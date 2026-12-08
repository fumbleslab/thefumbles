import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/martian-mono';
import './base.css';
import { fumbleSVG } from './fumble.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const num = (n) => (n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
export const usd = (n) => (n == null ? '—' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(0)}`);
export const utc = (iso) => (iso ? `${new Date(iso).toISOString().slice(11, 19)} UTC` : '—');

export const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
};

/** Poll /api/state; callback gets (state, error). */
const subs = [];
let last = null;
export function onState(fn) { subs.push(fn); if (last) fn(...last); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; }
let timer = null;
/** start (or re-time) the shared /api/state poll */
export function startPolling(ms = 15000) {
  clearInterval(timer);
  poll();
  timer = setInterval(poll, ms);
}
export const latest = () => last;
async function poll() {
  try { last = [await get('/api/state'), null]; } catch (e) { last = [last?.[0] ?? null, e]; }
  subs.forEach((f) => f(...last));
}

export function chrome(page) {
  const head = $('#top');
  head.innerHTML = `
    <a class="mark" href="/" aria-label="The Fumbles home">${fumbleSVG('mark-5', { size: 34, title: 'The Fumbles' })}<span>THE FUMBLES</span></a>
    <nav aria-label="Main">
      <span id="social"></span>
      <a href="/docs/" ${page === 'docs' ? 'aria-current="page"' : ''}>Docs</a>
      <a class="open" href="/app/" ${page === 'app' ? 'aria-current="page"' : ''}>Open app</a>
    </nav>`;
  // the home page has its own contract box; the other pages keep a floating bar
  const bar = $('#tokenbar') || document.createElement('div');
  bar.innerHTML = `<span class="dot"></span><span id="tb-text">[connecting]</span><span id="tb-actions"></span>`;
  let drawn = '';
  onState((s, err) => {
    bar.classList.toggle('is-error', !!err);
    if (!s) { $('#tb-text', bar).textContent = err ? '[live data offline, retrying]' : '[connecting]'; return; }
    const key = `${s.token}|${s.x}|${s.telegram}|${s.bot}|${s.github}`;
    if (key !== drawn) {
      drawn = key;
      $('#social').innerHTML = [s.x && `<a href="${s.x}" rel="noopener" target="_blank">X</a>`, s.telegram && `<a href="${s.telegram}" rel="noopener" target="_blank">Telegram</a>`, s.bot && `<a href="${s.bot}" rel="noopener" target="_blank">Bot</a>`, s.github && `<a href="${s.github}" rel="noopener" target="_blank">GitHub</a>`].filter(Boolean).join('');
      $('#tb-actions', bar).innerHTML = s.launched
        ? `<button type="button" id="copy">Copy CA</button><a class="buy-btn" href="${s.buyUrl}" rel="noopener" target="_blank">Buy on Pons</a>`
        : '';
      $('#copy', bar)?.addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(s.token); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed'; }
        setTimeout(() => { e.target.textContent = 'Copy CA'; }, 1600);
      });
    }
    $('#tb-text', bar).textContent = s.launched
      ? `CA ${short(s.token)} · mcap ${usd(s.market?.marketCapUsd)} · ${s.holders.indexing ? 'counting' : num(s.holders.count)} Fumbles`
      : 'Token opens at launch';
  });
  startPolling();
}
