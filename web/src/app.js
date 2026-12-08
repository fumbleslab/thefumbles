import { $, $$, onState, get, num, usd, short, reduced, startPolling, latest } from './shared.js';
import './app.css';
import { fumbleSVG, traits, svgURL, ACCESSORIES } from './fumble.js';
import { checker } from './checker.js';
import { drawCard, download, isAddress } from './card.js';
import { groupError, MILESTONES, pct } from './math.js';
import { RULES, VERDICTS } from './rules.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EXPLORER = 'https://explorer.chain.robinhood.com';
const ago = (ts) => { if (!ts) return '—'; const s = Math.max(0, Date.now() / 1000 - ts); return s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const hhmm = (ts) => (ts ? new Date(ts * 1000).toISOString().slice(11, 16) : '—');
const big = (n) => (n == null ? '—' : n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : num(n));
const eth = (n) => (n == null ? '—' : n >= 1 ? n.toFixed(3) : n >= 0.001 ? n.toFixed(4) : n.toExponential(2));

// ---------- settings (this browser only)
const prefs = { refresh: 15, motion: !reduced, compact: true, wallet: '', ...JSON.parse(localStorage.getItem('fumbles.prefs') || '{}') };
const savePrefs = () => localStorage.setItem('fumbles.prefs', JSON.stringify(prefs));

// ---------- toasts
export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3000);
}
async function copy(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Copy failed. Select the text instead.', 'bad'); }
}

// ---------- page frame helpers
const kpi = (id, label, src, tip) => `<div class="kpi"><dt>${label} <span class="src" data-tip="${esc(tip)}">${src}</span></dt><dd id="${id}"><span class="sk w60"></span></dd></div>`;
let pageNo = 1, pageId = 'home';
const head = (_n, title, line, tag = '') => `<header class="page-head"><div class="host" aria-hidden="true">${fumbleSVG(`host-${pageId}`, { size: 92 })}</div><div class="head-t"><p class="hud">Room ${String(pageNo).padStart(2, '0')} · ${title}${tag}</p><h1>${title}</h1><p class="bubble">${line}</p><p class="hud at" data-at></p></div></header>`;
const empty = (text, cta = '') => `<div class="empty-state">${fumbleSVG('empty-1', { size: 64 })}<p>${text}</p>${cta}</div>`;
const err = (text) => `<div class="empty-state bad">${fumbleSVG('err-1', { size: 64, state: 'wrong' })}<p>${text}</p><button type="button" class="btn" data-retry>Try again</button></div>`;
const skRows = (n, cols) => Array.from({ length: n }, () => `<tr class="sk-row">${Array.from({ length: cols }, () => '<td><span class="sk"></span></td>').join('')}</tr>`).join('');
const setAt = (block, label = 'read at block') => { const el = $('[data-at]'); if (el) el.textContent = block ? `${label} ${num(block)} · ${new Date().toISOString().slice(11, 19)} UTC` : ''; };
const setK = (id, html) => { const el = $(`#${id}`); if (el) el.innerHTML = html; };

/** sortable table: rows = data, cols = [{k, label, num, cell(row)}] */
function table(el, cols, rows, { sort = null, dir = -1, empty: none = 'Nothing yet.', limit = 200 } = {}) {
  let key = sort, d = dir;
  function draw() {
    const list = key ? [...rows].sort((a, b) => { const x = cols.find((c) => c.k === key).v(a), y = cols.find((c) => c.k === key).v(b); return (x > y ? 1 : x < y ? -1 : 0) * d; }) : rows;
    el.innerHTML = `<table><thead><tr>${cols.map((c) => `<th scope="col" class="${c.num ? 'num' : ''}">${c.v ? `<button type="button" data-sort="${c.k}" aria-label="Sort by ${c.label}">${c.label}${key === c.k ? (d > 0 ? ' ↑' : ' ↓') : ''}</button>` : c.label}</th>`).join('')}</tr></thead>
      <tbody>${list.length ? list.slice(0, limit).map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''}" data-l="${c.label}">${c.cell(r)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="none">${none}</td></tr>`}</tbody></table>`;
  }
  el.onclick = (e) => { const b = e.target.closest('[data-sort]'); if (!b) return; d = key === b.dataset.sort ? -d : -1; key = b.dataset.sort; draw(); };
  draw();
  return { set: (r) => { rows = r; draw(); } };
}

// ---------- charts (plain SVG)
function lineChart(points, { h = 220, color = '#ffc24b' } = {}) {
  if (points.length < 2) return '<p class="none">Not enough trades to draw a line yet.</p>';
  const W = 760, pad = 34;
  const xs = points.map((p) => p.t), ys = points.map((p) => p.v);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (t) => pad + ((t - x0) / (x1 - x0 || 1)) * (W - pad - 8), Y = (v) => 10 + (1 - (v - y0) / (y1 - y0 || 1)) * (h - 36);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
  const fmt = (v) => (v < 0.001 ? v.toExponential(2) : v.toFixed(6));
  return `<svg viewBox="0 0 ${W} ${h}" class="chart" role="img" aria-label="Price over the last ${points.length} trades">
    <line x1="${pad}" x2="${W}" y1="${Y(y1)}" y2="${Y(y1)}" class="grid"/><line x1="${pad}" x2="${W}" y1="${Y(y0)}" y2="${Y(y0)}" class="grid"/>
    <text x="${pad - 4}" y="${Y(y1) + 4}" text-anchor="end">${fmt(y1)}</text><text x="${pad - 4}" y="${Y(y0) + 4}" text-anchor="end">${fmt(y0)}</text>
    <path d="${path}L${X(x1)},${h - 26}L${X(x0)},${h - 26}Z" fill="${color}" opacity=".08"/><path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>
    <text x="${pad}" y="${h - 8}">${hhmm(x0)} UTC</text><text x="${W - 8}" y="${h - 8}" text-anchor="end">${hhmm(x1)} UTC</text></svg>`;
}
function bars(hours) {
  const W = 760, h = 150, max = Math.max(1e-12, ...hours.map((x) => x.buy + x.sell)), bw = (W - 40) / hours.length;
  return `<svg viewBox="0 0 ${W} ${h}" class="chart" role="img" aria-label="Buy and sell volume per hour, last 24 hours">${hours.map((x, i) => {
    const hb = (x.buy / max) * (h - 30), hs = (x.sell / max) * (h - 30), X = 30 + i * bw;
    return `<rect x="${X}" y="${h - 22 - hb - hs}" width="${bw - 3}" height="${hs}" fill="#ff5d8f" opacity=".8"><title>${hhmm(x.t)} UTC · sells ${eth(x.sell)}</title></rect><rect x="${X}" y="${h - 22 - hb}" width="${bw - 3}" height="${hb}" fill="#7ee8c8"><title>${hhmm(x.t)} UTC · buys ${eth(x.buy)}</title></rect>`;
  }).join('')}<text x="30" y="${h - 6}">${hhmm(hours[0].t)}</text><text x="${W - 8}" y="${h - 6}" text-anchor="end">now</text></svg>`;
}

// ---------- pages
const PAGES = [
  { id: 'home', title: 'Stage', icon: 'stage' },
  { id: 'activity', title: 'Wire', icon: 'wire' },
  { id: 'check', title: 'Check bench', icon: 'check', badge: 'NEW' },
  { id: 'vote', title: 'Group answer', icon: 'vote', needsVote: true },
  { id: 'lab', title: 'Noise lab', icon: 'lab' },
  { id: 'maker', title: 'Maker', icon: 'maker' },
  { id: 'grid', title: 'Grid', icon: 'grid' },
  { id: 'board', title: 'Scoreboard', icon: 'board' },
  { id: 'wallet', title: 'My Fumble', icon: 'me' },
  { id: 'market', title: 'Market', icon: 'market' },
  { id: 'proof', title: 'Proof', bar: true },
  { id: 'roadmap', title: 'Roadmap', bar: true },
  { id: 'settings', title: 'Settings', bar: true },
];
// little lab glyphs for the dock, 24×24, drawn with one stroke colour
const ICONS = {
  stage: '<path d="M3 19h18M5 19c0-5 3-9 7-9s7 4 7 9"/><circle cx="12" cy="6" r="2.5"/>',
  wire: '<path d="M2 12h4l2-6 4 12 3-9 2 3h5"/>',
  check: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 12 3 3 5-6"/>',
  vote: '<circle cx="8" cy="12" r="4"/><circle cx="16" cy="12" r="4"/><path d="M8 10v4M15 12h2"/>',
  lab: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M7.5 15h9"/>',
  maker: '<path d="m4 20 4-1 11-11-3-3L5 16z"/><path d="m14 7 3 3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  board: '<path d="M7 21h10M12 17v4M6 4h12v5a6 6 0 0 1-12 0zM6 6H3v1a3 3 0 0 0 3 3M18 6h3v1a3 3 0 0 1-3 3"/>',
  me: '<path d="M12 4c5 0 8 3 8 8 0 6-3 8-8 8s-8-2-8-8c0-5 3-8 8-8z"/><circle cx="9.5" cy="11" r="1"/><circle cx="14.5" cy="11" r="1"/><path d="M10 15c1 1 3 1 4 0"/>',
  market: '<path d="M3 17l5-5 4 3 8-8"/><path d="M15 7h5v5"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
const available = (p) => !p.needsVote || !!latest()?.[0]?.vote?.token;
let timers = [];
const every = (ms, fn) => { fn(); timers.push(setInterval(fn, ms)); };
let offs = [];
const watch = (fn) => offs.push(onState(fn));
const refreshMs = () => prefs.refresh * 1000;

const VIEWS = {
  // stage ------------------------------------------------------------
  async home(v) {
    v.innerHTML = `${head(1, 'Stage', 'Seventeen of us sit on this bench. Each runs one test on a token and we vote. Below is what we did last, and the wire is live.')}
      <dl class="kpis">${kpi('k-f', 'Fumbles', 'chain', 'Wallets holding the token, from Transfer events on Robinhood Chain')}${kpi('k-m', 'Market cap', 'Pons', 'From the Pons public API')}${kpi('k-c', 'Checks run', 'server', 'Fumble Check verdicts stored on this server, visitors and patrol')}${kpi('k-g', 'Group answer', 'contract', 'From FumbleVote on Robinhood Chain: right while fewer than half fumble')}</dl>
      <div class="work"><div class="col">
        <section class="panel stage-panel"><div class="stage" id="stage" aria-live="polite"><div class="seats" id="seats"></div><div class="floor"></div><p class="stage-say" id="stage-say"><span class="sk w60"></span></p></div>
          <div class="stage-foot"><span class="hud" id="stage-src"></span><a class="link" id="stage-open" href="#/check">Open the check bench</a></div></section>
        <section class="panel"><div class="panel-head"><h2>The wire</h2><a href="#/activity">Whole wire →</a></div><ol class="feed" id="h-feed">${'<li class="sk-row"><span class="sk w80"></span></li>'.repeat(6)}</ol></section>
      </div><aside class="act">
        <section class="panel"><h2>Give us a token</h2><p class="dim">Paste any Pons token address. We test it and vote.</p><form id="h-form" class="stack" novalidate><label class="sr" for="h-ca">Token address</label><input id="h-ca" type="text" placeholder="0x…" autocomplete="off" spellcheck="false"><button class="btn solid" type="submit">Run the check</button></form><p class="msg" role="alert"></p></section>
        <section class="panel"><h2>Latest verdicts</h2><div id="h-checks" class="table-wrap"><table><tbody>${skRows(4, 3)}</tbody></table></div></section>
      </aside></div>`;
    $('#h-form').onsubmit = (e) => { e.preventDefault(); const ca = $('#h-ca').value.trim(); if (!isAddress(ca)) { $('.msg', v).textContent = 'Enter a token address: 0x followed by 40 characters.'; return; } go(`check?ca=${ca}`); };
    let seatRows = null, lastCheck = null;
    // 17 seats on a curved bench; each one acts out its vote from the latest real check
    function seats() {
      const c = lastCheck;
      const votes = c ? [...Array(c.yes).fill('yes'), ...Array(c.no).fill('no'), ...Array(Math.max(0, 17 - c.yes - c.no)).fill('abstain')] : Array(17).fill('idle');
      $('#seats').innerHTML = votes.map((vote, i) => {
        const x = 4 + (i / 16) * 92, y = 8 + Math.sin((i / 16) * Math.PI) * 26;
        const who = seatRows?.[i]?.address || `seat-${i}`;
        return `<span class="seat ${vote}" style="left:${x}%;bottom:${y}%;--d:${(i % 5) * 0.15}s" title="${traits(who).name}: ${vote}">${fumbleSVG(who, { size: 64, state: vote === 'no' ? 'wrong' : 'ok' })}</span>`;
      }).join('');
      if (c) {
        $('#stage-say').innerHTML = `<b>${c.source === 'patrol' ? 'On patrol' : c.source === 'telegram' ? 'Asked on Telegram' : 'A visitor asked'}:</b> <a href="#/check?ca=${c.address}">${esc(c.symbol)}</a>. ${c.yes} fine, ${c.no} flagged${c.abstain ? `, ${c.abstain} sat out` : ''}. We say <b class="vd ${c.verdict}">${VERDICTS[c.verdict].title.replace(/\.$/, "")}</b>.`;
        $('#stage-src').textContent = `${ago(Date.parse(c.checkedAt) / 1000)} ago · seats ${seatRows ? 'are the first 17 holders' : 'are house Fumbles until launch'}`;
        $('#stage-open').href = `#/check?ca=${c.address}`;
      } else $('#stage-say').textContent = 'Nothing checked yet. Paste a token on the right and we get up.';
    }
    every(refreshMs(), async () => {
      try {
        const [a, c] = await Promise.all([get('/api/activity?kind=all'), get('/api/checks')]);
        setK('k-c', num(c.rows.length));
        if (c.rows[0]?.checkedAt !== lastCheck?.checkedAt) { lastCheck = c.rows[0] || null; seats(); }
        $('#h-feed').innerHTML = a.rows.length ? a.rows.slice(0, 8).map((r) => feedItem(r)).join('') : `<li class="none">No activity yet. The patrol checks new Pons launches every minute.</li>`;
        $('#h-checks').innerHTML = c.rows.length ? `<table><tbody>${c.rows.slice(0, 6).map((r) => `<tr><td data-l="Token"><a href="#/check?ca=${r.address}">${esc(r.symbol)}</a></td><td data-l="Verdict"><span class="vd ${r.verdict}">${VERDICTS[r.verdict].title}</span></td><td class="num" data-l="Fine">${r.yes}/${r.yes + r.no}</td></tr>`).join('')}</tbody></table>` : empty('No checks yet.');
        setAt(a.chain?.block);
      } catch { $('#h-feed').innerHTML = `<li>${err('The wire did not load.')}</li>`; }
    });
    watch(async (s) => {
      if (!s) return;
      setK('k-f', s.launched ? (s.holders.indexing ? '<span class="dim small">reading chain…</span>' : num(s.holders.count)) : '<span class="dim">at launch</span>');
      setK('k-m', s.launched ? usd(s.market?.marketCapUsd) : '<span class="dim">at launch</span>');
      setK('k-g', s.vote?.token ? (s.vote.voters ? `<span class="${s.vote.right ? 'ok' : 'bad'}">${s.vote.right ? 'right' : 'wrong'}</span> <span class="dim small">${s.vote.fumbled}/${s.vote.voters} fumbled</span>` : '<span class="dim small">no voters yet</span>') : '<span class="dim">at launch</span>');
      if (s.launched && !s.holders.indexing && s.holders.count && !seatRows) { try { seatRows = (await get('/api/holders')).rows.slice(0, 17); seats(); } catch {} }
    });
    seats();
  },

  // 02 ---------------------------------------------------------------
  async activity(v) {
    let kind = 'all', paused = false, seen = new Set();
    v.innerHTML = `${head(0, 'Wire', 'Everything that happens to us lands here first: trades, new Fumbles, bit flips and checks. It moves by itself.')}
      <dl class="kpis">${kpi('a-1', 'Events shown', 'server', 'Merged from trades, holders and checks')}${kpi('a-2', 'Checks last hour', 'server', 'Fumble Check verdicts in the last 60 minutes')}${kpi('a-3', 'Trades last hour', 'Pons', 'Trades of the token in the last 60 minutes')}${kpi('a-4', 'Patrolled launches', 'server', 'Fresh Pons launches the server checked by itself')}</dl>
      <div class="work"><div class="col"><section class="panel">
        <div class="panel-head"><div class="seg" role="group" aria-label="Filter">${['all', 'trades', 'joins', 'votes', 'checks'].map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === kind}">${k}</button>`).join('')}</div><span class="hud" id="a-state">live</span></div>
        <ol class="feed tall" id="a-feed">${'<li class="sk-row"><span class="sk w80"></span></li>'.repeat(10)}</ol></section></div>
      <aside class="act"><section class="panel"><h2>Stream</h2><p class="dim">The server patrols Pons: every fresh launch (8 to 90 minutes old) gets a Fumble Check, one at a time, so this feed moves at any hour.</p>
        <div class="stack"><button type="button" class="btn" id="a-pause">Pause</button><a class="btn" href="/api/activity" target="_blank">Raw JSON</a></div>
        <dl class="mini" id="a-mini"></dl></section></aside></div>`;
    $('.seg', v).onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; $$('.seg button', v).forEach((x) => x.setAttribute('aria-pressed', x === b)); seen = new Set(); load(); };
    $('#a-pause').onclick = (e) => { paused = !paused; e.target.textContent = paused ? 'Resume' : 'Pause'; $('#a-state').textContent = paused ? 'paused' : 'live'; };
    async function load() {
      if (paused) return;
      try {
        const [a, c] = await Promise.all([get(`/api/activity?kind=${kind}`), get('/api/checks')]);
        const now = Date.now() / 1000;
        $('#a-feed').innerHTML = a.rows.length ? a.rows.map((r) => feedItem(r, seen.size && !seen.has(key(r)))).join('') : `<li class="none">${kind === 'trades' || kind === 'joins' ? 'Trades, new Fumbles and votes start at launch.' : 'Nothing yet.'}</li>`;
        a.rows.forEach((r) => seen.add(key(r)));
        setK('a-1', num(a.rows.length));
        setK('a-2', num(c.rows.filter((r) => now - Date.parse(r.checkedAt) / 1000 < 3600).length));
        const s = latest()?.[0];
        setK('a-3', s?.launched ? num(a.rows.filter((r) => r.kind === 'trade' && now - r.ts < 3600).length) : '<span class="dim">at launch</span>');
        setK('a-4', num(c.patrol.checked));
        $('#a-mini').innerHTML = `<div><dt>Last patrol</dt><dd>${c.patrol.last ? `${ago(Date.parse(c.patrol.last.at) / 1000)} ago` : 'starting'}</dd></div><div><dt>Launch index</dt><dd>${c.indexReady ? 'ready' : 'loading'}</dd></div>`;
        setAt(a.chain?.block);
      } catch { $('#a-feed').innerHTML = `<li>${err('Activity did not load.')}</li>`; }
    }
    const key = (r) => `${r.kind}${r.tx || r.address || r.who}${r.ts}`;
    every(Math.min(10_000, refreshMs()), load);
  },

  // 03 ---------------------------------------------------------------
  async check(v, q) {
    let verdict = 'all', term = '';
    v.innerHTML = `${head(0, 'Check bench', 'Paste any Pons token. Seventeen of us each test one thing from public data, and the majority decides.', ' <span class="badge">NEW</span>')}
      <dl class="kpis">${kpi('c-1', 'Verdicts stored', 'server', 'Every check, from visitors and the patrol')}${kpi('c-2', 'Read steady', 'server', 'Share of stored verdicts that read steady')}${kpi('c-3', 'Most raised flag', 'server', 'The rule that flags most often across stored verdicts')}${kpi('c-4', 'Patrolled', 'server', 'Fresh launches checked by the server')}</dl>
      <div class="work"><div class="col"><section class="panel"><div id="checker"></div></section>
        <section class="panel"><div class="panel-head"><h2>History</h2><div class="tools"><label class="sr" for="c-q">Filter by ticker</label><input id="c-q" type="text" placeholder="Filter ticker" autocomplete="off"><div class="seg" role="group" aria-label="Verdict">${['all', 'steady', 'shaky', 'unsure'].map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === 'all'}">${k}</button>`).join('')}</div></div></div><div id="c-table" class="table-wrap"><table><tbody>${skRows(6, 6)}</tbody></table></div></section></div>
      <aside class="act"><section class="panel"><h2>How often each rule flags</h2><p class="dim">Across every stored verdict.</p><ol class="rules" id="c-rules"></ol><a class="btn" href="/docs/#check">Rules in the docs</a></section></aside></div>`;
    const c = checker($('#checker'), { remember: true });
    if (q.get('ca')) c.run(q.get('ca'));
    const cols = [
      { k: 'sym', label: 'Token', v: (r) => r.symbol.toLowerCase(), cell: (r) => `<button type="button" class="link" data-run="${r.address}">${esc(r.symbol)}</button> <span class="dim">${esc(r.name || '')}</span>` },
      { k: 'v', label: 'Verdict', v: (r) => r.yes - r.no, cell: (r) => `<span class="vd ${r.verdict}">${VERDICTS[r.verdict].title}</span>` },
      { k: 'score', label: 'Fine', num: true, v: (r) => r.yes / Math.max(1, r.yes + r.no), cell: (r) => `${r.yes}/${r.yes + r.no}` },
      { k: 'mc', label: 'Mcap', num: true, v: (r) => r.marketCapUsd ?? 0, cell: (r) => usd(r.marketCapUsd) },
      { k: 'by', label: 'By', v: (r) => r.source, cell: (r) => (r.source === 'patrol' ? 'patrol' : r.source === 'telegram' ? 'telegram' : 'visitor') },
      { k: 't', label: 'Checked', num: true, v: (r) => Date.parse(r.checkedAt), cell: (r) => `${ago(Date.parse(r.checkedAt) / 1000)} ago` },
    ];
    let all = [];
    const t = table($('#c-table'), cols, [], { sort: 't', empty: 'No verdicts match.' });
    const filter = () => t.set(all.filter((r) => (verdict === 'all' || r.verdict === verdict) && (!term || r.symbol.toLowerCase().includes(term))));
    $('#c-q').oninput = (e) => { term = e.target.value.trim().toLowerCase(); filter(); };
    $('.panel-head .seg', v).onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; verdict = b.dataset.k; $$('.panel-head .seg button', v).forEach((x) => x.setAttribute('aria-pressed', x === b)); filter(); };
    $('#c-table').addEventListener('click', (e) => { const a = e.target.closest('[data-run]')?.dataset.run; if (a) { c.run(a); scrollTo({ top: 0, behavior: 'smooth' }); } });
    every(20_000, async () => {
      try {
        const d = await get('/api/checks');
        all = d.rows; filter();
        const steady = all.filter((r) => r.verdict === 'steady').length;
        const flags = Object.fromEntries(RULES.map((r) => [r.id, 0]));
        all.forEach((r) => (r.flags || []).forEach((f) => { if (f in flags) flags[f]++; }));
        const top = RULES.map((r) => ({ ...r, n: flags[r.id] })).sort((a, b) => b.n - a.n);
        setK('c-1', num(all.length)); setK('c-2', all.length ? `${Math.round((steady / all.length) * 100)}%` : '—');
        setK('c-3', top[0]?.n ? `<span class="small">${esc(top[0].label)}</span>` : '—'); setK('c-4', num(d.patrol.checked));
        $('#c-rules').innerHTML = top.map((r) => `<li><span>${esc(r.label)}</span><i style="--p:${all.length ? r.n / all.length : 0}"></i><b>${all.length ? Math.round((r.n / all.length) * 100) : 0}%</b></li>`).join('');
        setAt(latest()?.[0]?.chain?.block);
      } catch { $('#c-table').innerHTML = err('History did not load.'); }
    });
  },

  // 04 ---------------------------------------------------------------
  async lab(v) {
    v.innerHTML = `${head(0, 'Noise lab', 'Each of us is wrong now and then, on our own. Turn the noise up and see how often the majority is wrong.')}
      <dl class="kpis">${kpi('l-1', 'Group wrong (exact)', 'math', 'Binomial sum, see the docs')}${kpi('l-2', 'One Fumble wrong', 'you', 'Set with the slider')}${kpi('l-3', 'Voters', 'you', 'Odd number, so there is no tie')}${kpi('l-4', 'Live grid size', 'chain', 'Wallets holding the token now')}</dl>
      <div class="work"><div class="col"><section class="panel"><h2>Error as the group grows</h2><div id="curve"></div><p class="hud">Dots mark 17, 49, 97 and 288, the code sizes from the grid.</p></section>
        <section class="panel"><h2>Table</h2><div class="table-wrap" id="l-table"></div></section></div>
      <aside class="act"><section class="panel"><h2>Set the noise</h2>
        <label for="p">Chance one Fumble is wrong: <b id="p-out">10%</b></label><input id="p" type="range" min="0" max="60" step="1" value="10">
        <label for="n">Fumbles voting: <b id="n-out">17</b></label><input id="n" type="range" min="1" max="289" step="2" value="17">
        <div class="stack"><button type="button" class="btn" id="use-live" disabled>Use the live grid</button><button type="button" class="btn solid" id="run">Run 1,000 votes</button></div>
        <p id="trial" class="dim" aria-live="polite">Run the votes to compare a random trial with the exact number.</p><p id="verdict" class="dim"></p></section></aside></div>`;
    const pIn = $('#p'), nIn = $('#n');
    function curve(p) {
      const W = 720, H = 220, L = 44, B = 24, x = (n) => L + ((n - 1) / 288) * (W - L - 10), y = (val) => 10 + (1 - val) * (H - B - 10);
      const pts = []; for (let n = 1; n <= 289; n += 2) pts.push(`${x(n).toFixed(1)},${y(groupError(n, p)).toFixed(1)}`);
      return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Group error against number of voters">${[0, 0.5, 1].map((val) => `<line x1="${L}" x2="${W - 10}" y1="${y(val)}" y2="${y(val)}" class="grid"/><text x="${L - 8}" y="${y(val) + 4}" text-anchor="end">${val * 100}%</text>`).join('')}<polyline points="${pts.join(' ')}" fill="none" stroke="#7ee8c8" stroke-width="2.5"/>${MILESTONES.map((m) => `<circle cx="${x(m.n)}" cy="${y(groupError(m.n, p))}" r="4.5" fill="#ffc24b"/><text x="${x(m.n)}" y="${H - 6}" text-anchor="middle">${m.n}</text>`).join('')}</svg>`;
    }
    function draw() {
      const p = pIn.value / 100, n = Number(nIn.value), e = groupError(n, p);
      $('#p-out').textContent = `${pIn.value}%`; $('#n-out').textContent = n;
      setK('l-1', pct(e)); setK('l-2', `${pIn.value}%`); setK('l-3', num(n));
      $('#verdict').textContent = p === 0 ? 'No noise, no mistakes.' : p < 0.5 ? 'Below 50% noise, a bigger group is safer.' : p > 0.5 ? 'Above 50% noise, a bigger group is worse.' : 'At exactly 50% the group is a coin toss.';
      $('#curve').innerHTML = curve(p);
      $('#l-table').innerHTML = `<table><thead><tr><th scope="col">Voters</th>${[0.01, 0.05, 0.1, 0.2, 0.3].map((q) => `<th scope="col" class="num">p ${q * 100}%</th>`).join('')}</tr></thead><tbody>${[1, 3, 17, 49, 97, 287].map((m) => `<tr><td data-l="Voters">${m}</td>${[0.01, 0.05, 0.1, 0.2, 0.3].map((q) => `<td class="num" data-l="p ${q * 100}%">${pct(groupError(m, q))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    pIn.oninput = nIn.oninput = () => { draw(); $('#trial').textContent = 'Run the votes to compare a random trial with the exact number.'; };
    $('#use-live').onclick = () => { const c = latest()?.[0]?.holders.count || 1; nIn.value = Math.min(289, c % 2 ? c : Math.max(1, c - 1)); draw(); toast(`Using ${nIn.value} voters`); };
    $('#run').onclick = () => { const p = pIn.value / 100, n = Number(nIn.value); let bad = 0; for (let t = 0; t < 1000; t++) { let w = 0; for (let i = 0; i < n; i++) if (Math.random() < p) w++; if (w > n / 2) bad++; } $('#trial').textContent = `This trial: the group was wrong ${bad} times in 1,000.`; };
    draw();
    watch((s) => { const live = s?.launched && !s.holders.indexing ? s.holders.count : 0; setK('l-4', s?.launched ? num(live) : '<span class="dim">at launch</span>'); const b = $('#use-live'); if (b) b.disabled = live < 1; setAt(s?.chain?.block); });
  },

  // maker ------------------------------------------------------------
  async maker(v, q) {
    let seed = q.get('s') || prefs.wallet || 'wobbly';
    let wall = [], src = 'random';
    const fresh = () => Array.from({ length: 24 }, () => `0x${Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('')}`);
    v.innerHTML = `${head(0, 'Maker', 'Every one of us is drawn from text. The same wallet or word gives the same Fumble, everywhere on this site.')}
      <dl class="kpis">${kpi('k-1', 'Possible Fumbles', 'code', 'Names × bodies × skins × eyes × mouths × accessories')}${kpi('k-2', 'Name', 'code', 'Picked from the seed')}${kpi('k-3', 'Accessory', 'code', 'Picked from the seed')}${kpi('k-4', 'In the grid', 'chain', 'Holder wallets, each one a Fumble')}</dl>
      <div class="work"><div class="col"><section class="panel"><div class="maker"><div id="mk-big" class="mk-big"></div><div><p class="hud" id="mk-seed"></p><h2 id="mk-name"></h2><dl class="mini" id="mk-traits"></dl></div></div></section>
        <section class="panel"><div class="panel-head"><h2>Gallery</h2><div class="seg" role="group" aria-label="Gallery source"><button type="button" data-g="random" aria-pressed="true">random</button><button type="button" data-g="holders" aria-pressed="false">holders</button></div></div><div class="wall" id="mk-wall"></div><p class="hud">Tap one to open it above.</p></section></div>
      <aside class="act"><section class="panel"><h2>Draw one</h2><form id="mk-form" class="stack" novalidate><label for="mk-in">Wallet or any word</label><input id="mk-in" type="text" maxlength="64" autocomplete="off" spellcheck="false" value="${esc(seed)}"><button class="btn solid" type="submit">Draw</button></form>
        <div class="stack"><button type="button" class="btn" id="mk-rand">Random wallet</button><button type="button" class="btn" id="mk-svg">Save SVG</button><button type="button" class="btn" id="mk-link">Copy link</button></div><p class="msg" role="alert"></p></section></aside></div>`;
    setK('k-1', num(12 * 12 * 4 * 4 * 4 * 4 * ACCESSORIES.length));
    function draw(s) {
      seed = s; const t = traits(s);
      $('#mk-big').innerHTML = fumbleSVG(s, { size: 220 });
      $('#mk-seed').textContent = isAddress(s) ? short(s) : `“${s}”`;
      $('#mk-name').textContent = t.name;
      $('#mk-traits').innerHTML = `<div><dt>Body</dt><dd>${t.body + 1} of 4</dd></div><div><dt>Skin</dt><dd>${t.skin + 1} of 4</dd></div><div><dt>Eyes</dt><dd>${t.eyes + 1} of 4</dd></div><div><dt>Mouth</dt><dd>${t.mouth + 1} of 4</dd></div><div><dt>Tilt</dt><dd>${t.tilt}°</dd></div>`;
      setK('k-2', esc(t.name)); setK('k-3', t.accessory);
      history.replaceState(null, '', `#/maker?s=${encodeURIComponent(s)}`);
    }
    const paintWall = () => { $('#mk-wall').innerHTML = wall.length ? wall.map((a) => `<button type="button" data-s="${a}" aria-label="${traits(a).name}">${fumbleSVG(a, { size: 64 })}<span>${traits(a).name}</span></button>`).join('') : empty('No holders yet. The holder gallery fills at launch.'); };
    async function loadWall() {
      if (src === 'random') wall = fresh();
      else { const s = latest()?.[0]; try { wall = s?.launched && !s.holders.indexing ? (await get('/api/holders')).rows.slice(0, 48).map((r) => r.address) : []; } catch { wall = []; toast('Holders did not load.', 'bad'); } }
      paintWall();
    }
    $('#mk-form').onsubmit = (e) => { e.preventDefault(); const s = $('#mk-in').value.trim(); if (!s) { $('.msg', v).textContent = 'Type a wallet or a word.'; return; } $('.msg', v).textContent = ''; draw(s); };
    $('#mk-rand').onclick = () => { const a = fresh()[0]; $('#mk-in').value = a; draw(a); };
    $('#mk-svg').onclick = () => { const a = document.createElement('a'); a.href = svgURL(seed); a.download = `fumble-${traits(seed).name.replace(/\s+/g, '-').toLowerCase()}.svg`; a.click(); toast('SVG saved'); };
    $('#mk-link').onclick = () => copy(`${location.origin}/app/#/maker?s=${encodeURIComponent(seed)}`, 'Link copied');
    $('#mk-wall').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { $('#mk-in').value = b.dataset.s; draw(b.dataset.s); scrollTo({ top: 0, behavior: prefs.motion ? 'smooth' : 'auto' }); } };
    $('.panel-head .seg', v).onclick = (e) => { const b = e.target.closest('[data-g]'); if (!b) return; src = b.dataset.g; $$('.panel-head .seg button', v).forEach((x) => x.setAttribute('aria-pressed', x === b)); loadWall(); };
    draw(seed); loadWall();
    watch((s) => { setK('k-4', s?.launched ? (s.holders.indexing ? '<span class="dim small">reading chain…</span>' : num(s.holders.count)) : '<span class="dim">at launch</span>'); setAt(s?.chain?.block); });
  },

  // 05 ---------------------------------------------------------------
  async grid(v) {
    v.innerHTML = `${head(0, 'Grid', 'Every wallet that holds is one of us, in the order it joined. The grid grows in real error-correcting code sizes.')}
      <dl class="kpis">${kpi('g-1', 'Fumbles', 'chain', 'Wallets holding the token, contracts left out')}${kpi('g-2', 'Code size reached', 'chain', 'Largest milestone the holder count has passed')}${kpi('g-3', 'To next size', 'chain', 'Wallets still needed for the next milestone')}${kpi('g-4', 'Newest Fumble', 'chain', 'Approximate time the latest wallet first received the token')}</dl>
      <div class="work"><div class="col"><section class="panel"><div class="panel-head"><h2>The grid</h2><span class="hud">join order →</span></div><div class="fgrid" id="g-grid"></div><div class="peek" id="peek" aria-live="polite"><p class="dim">Tap a Fumble to see who it is.</p></div></section>
        <section class="panel"><h2>Code sizes</h2><ol class="stones" id="g-stones"></ol></section></div>
      <aside class="act"><section class="panel"><h2>Find yours</h2><p class="dim">Paste a wallet to open its portfolio and card.</p><form id="g-form" class="stack" novalidate><label class="sr" for="g-a">Wallet address</label><input id="g-a" type="text" placeholder="0x…" autocomplete="off" spellcheck="false"><button class="btn solid" type="submit">Open portfolio</button></form><p class="msg" role="alert"></p></section>
        <section class="panel"><h2>The bench</h2><div class="bench" id="g-bench"></div></section></aside></div>`;
    $('#g-form').onsubmit = (e) => { e.preventDefault(); const a = $('#g-a').value.trim(); if (!isAddress(a)) { $('.msg', v).textContent = 'Enter a wallet address: 0x followed by 40 characters.'; return; } go(`wallet?a=${a}`); };
    bench($('#g-bench'));
    let rows = [], sig = '';
    $('#g-grid').onclick = (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const r = rows.find((x) => x.address === b.dataset.a);
      $('#peek').innerHTML = `${fumbleSVG(r.address, { size: 76 })}<div><h3>${traits(r.address).name}</h3><p class="hud">#${r.joined} · ${short(r.address)} · ${r.share.toFixed(2)}%</p></div><a class="btn" href="#/wallet?a=${r.address}">Open portfolio</a>`;
    };
    holderLoop(async (s, d) => {
      const count = d?.rows.length ?? 0;
      const reached = [...MILESTONES].reverse().find((m) => count >= m.n), next = MILESTONES.find((m) => m.n > count);
      const wait = s.launched && !d ? '<span class="dim small">reading chain…</span>' : null;
      setK('g-1', wait || (s.launched ? num(count) : '<span class="dim">at launch</span>'));
      setK('g-2', wait || (reached ? reached.name : 'none yet')); setK('g-3', wait || (next ? `${next.n - count} to ${next.n}` : 'all filled'));
      $('#g-stones').innerHTML = MILESTONES.map((m) => `<li class="${count >= m.n ? 'done' : ''}"><span class="n">${m.n}</span><span class="t">${m.name}</span><span class="d">${m.note}</span><i style="--p:${Math.min(1, count / m.n)}"></i></li>`).join('');
      if (!d) { $('#g-grid').innerHTML = Array.from({ length: 17 }, () => '<span class="ghost"></span>').join('') + `<p class="none span">${s.launched ? 'Reading transfers from the chain…' : 'No Fumbles yet. The grid fills when the token launches.'}</p>`; setK('g-4', '—'); return; }
      rows = d.rows;
      const vb = s.vote?.token ? (await get('/api/vote').catch(() => null))?.bits || {} : {};
      const a = await get('/api/activity?kind=joins').catch(() => null);
      const newest = a?.rows?.[0];
      setK('g-4', newest ? `≈ ${ago(newest.ts)} ago` : '—');
      const now = rows.map((r) => r.address + r.balance + (vb[r.address] ?? '')).join();
      if (now === sig) return; sig = now;
      $('#g-grid').innerHTML = rows.map((r) => `<button type="button" data-a="${r.address}" aria-label="Number ${r.joined}, ${traits(r.address).name}">${fumbleSVG(r.address, { size: 52, state: vb[r.address] === 1 ? 'wrong' : 'ok' })}</button>`).join('') + Array.from({ length: Math.max(0, (next?.n ?? count) - count) }, () => '<span class="ghost" aria-hidden="true"></span>').join('');
      if (!rows.length) $('#g-grid').insertAdjacentHTML('beforeend', '<p class="none span">No wallets hold yet.</p>');
    });
  },

  // scoreboard -------------------------------------------------------
  async board(v) {
    v.innerHTML = `${head(0, 'Scoreboard', 'Who holds the most of us. Contracts such as the curve and pools do not get a seat on this board.')}
      <dl class="kpis">${kpi('b-1', 'Holders', 'chain', 'Wallets with a balance above zero')}${kpi('b-2', 'Top 10 share', 'chain', 'Share of the wallet-held supply in the 10 largest wallets')}${kpi('b-3', 'Median holding', 'chain', 'Middle balance among holder wallets')}${kpi('b-4', 'Your rank', 'chain', 'For the wallet saved in this browser')}</dl>
      <div class="work"><div class="col"><section class="panel"><ol class="podium" id="b-pod" aria-label="Top three"></ol></section>
        <section class="panel board-panel"><div class="panel-head"><h2>The board</h2><div class="tools"><label class="sr" for="b-q">Find a wallet</label><input id="b-q" type="text" placeholder="Search 0x…" autocomplete="off" spellcheck="false"></div></div><div id="b-table" class="table-wrap led"><table><tbody>${skRows(8, 5)}</tbody></table></div></section></div>
      <aside class="act"><section class="panel"><h2>Where do I stand?</h2><form id="b-form" class="stack" novalidate><label class="sr" for="b-a">Wallet address</label><input id="b-a" type="text" placeholder="0x…" value="${esc(prefs.wallet)}" autocomplete="off" spellcheck="false"><button class="btn solid" type="submit">Find my rank</button></form><p class="msg" role="alert"></p><div id="b-me"></div></section></aside></div>`;
    const cols = [
      { k: 'rank', label: 'No.', num: true, v: (r) => -r.balance, cell: (r) => `<b class="digits">${String(r.rank).padStart(3, '0')}</b>` },
      { k: 'name', label: 'Fumble', v: (r) => traits(r.address).name, cell: (r) => `<a class="who" href="#/wallet?a=${r.address}">${fumbleSVG(r.address, { size: 30 })}<span>${traits(r.address).name}<small class="mono dim">${short(r.address)}</small></span></a>` },
      { k: 'bal', label: 'Holding', num: true, v: (r) => r.balance, cell: (r) => `<span class="digits">${big(r.balance)}</span>` },
      { k: 'share', label: 'Share', num: true, v: (r) => r.share, cell: (r) => `${r.share.toFixed(2)}%` },
      { k: 'joined', label: 'Grid no.', num: true, v: (r) => -r.joined, cell: (r) => r.joined },
    ];
    let rows = [], term = '';
    const t = table($('#b-table'), cols, [], { sort: 'bal', empty: 'No holders yet.' });
    const draw = () => t.set(rows.filter((r) => !term || r.address.includes(term)));
    $('#b-q').oninput = (e) => { term = e.target.value.trim().toLowerCase(); draw(); };
    const me = (a) => { const r = rows.find((x) => x.address === a.toLowerCase()); setK('b-4', r ? `#${r.rank}` : '—'); $('#b-me').innerHTML = r ? `<div class="me">${fumbleSVG(r.address, { size: 64 })}<div><h3>#${r.rank} of ${rows.length}</h3><p class="dim">${big(r.balance)} · ${r.share.toFixed(2)}%</p></div></div>` : `<p class="dim">${rows.length ? 'That wallet is not on the board.' : 'The board fills at launch.'}</p>`; };
    $('#b-form').onsubmit = (e) => { e.preventDefault(); const a = $('#b-a').value.trim(); if (!isAddress(a)) { $('.msg', v).textContent = 'Enter a wallet address: 0x followed by 40 characters.'; return; } $('.msg', v).textContent = ''; prefs.wallet = a; savePrefs(); me(a); };
    const podium = (top) => {
      $('#b-pod').innerHTML = [1, 0, 2].map((i) => { const r = top[i]; return `<li class="p${i + 1}">${r ? `<a href="#/wallet?a=${r.address}">${fumbleSVG(r.address, { size: i ? 72 : 96 })}<b>${traits(r.address).name}</b><span class="mono dim">${short(r.address)}</span><span class="digits">${big(r.balance)}</span></a>` : `${fumbleSVG(`empty-pod-${i}`, { size: i ? 72 : 96 })}<b class="dim">Open seat</b>`}<span class="step">${i + 1}</span></li>`; }).join('');
    };
    podium([]);
    holderLoop((s, d) => {
      if (!d) { $('#b-table').innerHTML = empty(s.launched ? 'Reading transfers from the chain…' : 'The board fills when the token launches.'); setK('b-1', s.launched ? '<span class="dim small">reading chain…</span>' : '<span class="dim">at launch</span>'); setK('b-2', '—'); setK('b-3', '—'); setK('b-4', '—'); return; }
      const sorted = [...d.rows].sort((a, b) => b.balance - a.balance);
      rows = sorted.map((r, i) => ({ ...r, rank: i + 1 }));
      if (!$('#b-table table thead')) t.set([]);
      draw(); podium(rows.slice(0, 3));
      setK('b-1', num(rows.length)); setK('b-2', `${sorted.slice(0, 10).reduce((a, r) => a + r.share, 0).toFixed(1)}%`);
      setK('b-3', rows.length ? big(sorted[Math.floor(rows.length / 2)].balance) : '—');
      if (prefs.wallet) me(prefs.wallet); else setK('b-4', '—');
    });
  },

  // 07 ---------------------------------------------------------------
  async wallet(v, q) {
    const start = q.get('a') || prefs.wallet || connected || '';
    v.innerHTML = `${head(0, 'My Fumble', 'One wallet: its Fumble, balance, rank, its bit in the group answer and every trade it made.')}
      <dl class="kpis">${kpi('w-1', 'Balance', 'chain', 'Token balance from replayed Transfer events')}${kpi('w-2', 'Value', 'Pons', 'Balance × Pons price')}${kpi('w-3', 'Rank', 'chain', 'Position by balance among holder wallets')}${kpi('w-4', 'Trades', 'Pons', 'Trades by this wallet in the Pons trade history')}</dl>
      <div class="work"><div class="col"><section class="panel" id="w-main">${empty('Paste a wallet on the right, or connect one.')}</section></div>
      <aside class="act"><section class="panel"><h2>Wallet</h2><form id="w-form" class="stack" novalidate><label class="sr" for="w-a">Wallet address</label><input id="w-a" type="text" placeholder="0x…" value="${esc(start)}" autocomplete="off" spellcheck="false"><button class="btn solid" type="submit">Open</button></form><p class="msg" role="alert"></p><p class="hud">Read only. Nothing is signed here.</p></section>
        <section class="panel" id="w-card-panel" hidden><h2>Card</h2><canvas id="w-card" role="img"></canvas><button type="button" class="btn" id="w-save">Save PNG</button></section></aside></div>`;
    async function open(a) {
      if (!isAddress(a)) { $('.msg', v).textContent = 'Enter a wallet address: 0x followed by 40 characters.'; return; }
      $('.msg', v).textContent = '';
      a = a.toLowerCase(); prefs.wallet = a; savePrefs();
      history.replaceState(null, '', `#/wallet?a=${a}`);
      $('#w-main').innerHTML = `<div class="sk-block"><span class="sk w40"></span><span class="sk w80"></span><span class="sk w60"></span></div>`;
      try {
        const w = await get(`/api/wallet?a=${a}`);
        const t = traits(a);
        setK('w-1', w.launched ? big(w.balance) : '<span class="dim">at launch</span>');
        setK('w-2', w.valueUsd != null ? usd(w.valueUsd) : '—');
        setK('w-3', w.rank ? `#${w.rank} <span class="dim small">of ${w.of}</span>` : '—');
        setK('w-4', num(w.trades.count));
        setAt(w.lastBlock);
        $('#w-main').innerHTML = `<div class="who-big">${fumbleSVG(a, { size: 120 })}<div><p class="hud">${w.holding ? `Fumble #${w.joined}${w.joinedAt ? ` · joined ≈ ${ago(w.joinedAt)} ago` : ''}` : w.launched ? 'Not in the grid' : 'The grid fills at launch'}</p><h2>${t.name}</h2><p class="mono dim">${a} <button type="button" class="link" data-copy="${a}">Copy</button> · <a href="${EXPLORER}/address/${a}" rel="noopener" target="_blank">Explorer</a></p></div></div>
          <dl class="mini wide"><div><dt>Share of wallet supply</dt><dd>${w.share.toFixed(3)}%</dd></div><div><dt>Bought</dt><dd>${big(w.trades.boughtTokens)} for ${eth(w.trades.boughtQuote)} ${w.quote}</dd></div><div><dt>Sold</dt><dd>${big(w.trades.soldTokens)} for ${eth(w.trades.soldQuote)} ${w.quote}</dd></div><div><dt>Group answer bit</dt><dd>${w.vote ? (w.vote.bit == null ? '<a href="#/vote">not in the vote</a>' : w.vote.bit ? '<span class="bad">fumbled</span>' : '<span class="ok">steady</span>') : 'opens at launch'}</dd></div><div><dt>Average buy</dt><dd>${w.trades.boughtTokens ? `${(w.trades.boughtQuote / w.trades.boughtTokens).toExponential(3)} ${w.quote}` : '—'}</dd></div></dl>
          <h3>Trades</h3><div class="table-wrap" id="w-trades"></div>`;
        table($('#w-trades'), [
          { k: 't', label: 'Time', num: true, v: (r) => r.ts, cell: (r) => `${hhmm(r.ts)} UTC · ${ago(r.ts)} ago` },
          { k: 's', label: 'Side', v: (r) => r.side, cell: (r) => `<span class="side ${r.side}">${r.side}</span>` },
          { k: 'a', label: 'Tokens', num: true, v: (r) => r.tokens, cell: (r) => big(r.tokens) },
          { k: 'q', label: w.quote, num: true, v: (r) => r.quote, cell: (r) => eth(r.quote) },
          { k: 'x', label: 'Tx', cell: (r) => `<a class="mono" href="${EXPLORER}/tx/${r.tx}" rel="noopener" target="_blank">${short(r.tx)}</a>` },
        ], w.trades.rows, { sort: 't', empty: w.launched ? 'No trades by this wallet in the history we hold.' : 'Trades start at launch.' });
        $('#w-card-panel').hidden = false;
        await drawCard($('#w-card'), a, w.joined);
      } catch (e) { $('#w-main').innerHTML = err(e.message || 'The wallet did not load.'); }
    }
    $('#w-form').onsubmit = (e) => { e.preventDefault(); open($('#w-a').value.trim()); };
    $('#w-save').onclick = () => { download($('#w-card'), prefs.wallet); toast('Card saved'); };
    v.addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy, 'Address copied'); if (e.target.closest('[data-retry]')) open($('#w-a').value.trim()); });
    if (start) open(start);
    else ['w-1', 'w-2', 'w-3', 'w-4'].forEach((id) => setK(id, '—'));
  },

  // group answer (FumbleVote) -----------------------------------------
  async vote(v) {
    v.innerHTML = `${head(0, 'Group answer', 'Each holder wallet is one of us with one bit. Steady is right, fumbled is wrong. The group answer is the majority, so it stays right while fewer than half of us fumble.')}
      <dl class="kpis">${kpi('v-1', 'Group answer', 'contract', 'groupRight() on FumbleVote: true while fumbled × 2 < voters')}${kpi('v-2', 'Voters', 'contract', 'Wallets in the vote, voters()')}${kpi('v-3', 'Fumbled', 'contract', 'Wallets whose bit is 1, fumbled()')}${kpi('v-4', 'Moves', 'contract', 'Every join, flip and drop ever made')}</dl>
      <div class="work"><div class="col"><section class="panel"><div class="panel-head"><h2>The bits</h2><span class="hud"><i class="key buy"></i>steady <i class="key sell"></i>fumbled</span></div><div class="meter" id="v-meter"></div><div class="fgrid" id="v-grid"></div></section>
        <section class="panel"><div class="panel-head"><h2>Every move</h2><div class="seg" role="group" aria-label="Move type">${['all', 'joined', 'flipped', 'dropped'].map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === 'all'}">${k}</button>`).join('')}</div></div><div id="v-table" class="table-wrap"><table><tbody>${skRows(5, 4)}</tbody></table></div></section></div>
      <aside class="act"><section class="panel"><h2>Your bit</h2><div id="v-me"><p class="dim">Connect a wallet that holds to join, then flip your bit whenever you like. Each move is one small transaction you sign.</p></div><div class="stack" id="v-acts"></div><p class="msg" role="alert"></p></section>
        <section class="panel"><h2>Drop a seller</h2><p class="dim">A wallet that sold below the minimum still counts until someone drops it. Anyone may.</p><form id="v-drop" class="stack" novalidate><label class="sr" for="v-da">Wallet to drop</label><input id="v-da" type="text" placeholder="0x…" autocomplete="off" spellcheck="false"><button class="btn" type="submit">Drop it</button></form></section>
        <section class="panel"><h2>Contract</h2><dl class="mini" id="v-c"></dl></section></aside></div>`;
    let d = null, kind = 'all';
    const tt = table($('#v-table'), [
      { k: 'b', label: 'Block', num: true, v: (r) => r.block, cell: (r) => num(r.block) },
      { k: 'w', label: 'Fumble', v: (r) => traits(r.who).name, cell: (r) => `<a class="who" href="#/wallet?a=${r.who}">${fumbleSVG(r.who, { size: 26, state: r.fumbledBit === 1 ? 'wrong' : 'ok' })}${traits(r.who).name}</a>` },
      { k: 'a', label: 'Move', v: (r) => r.action, cell: (r) => (r.action === 'flipped' ? (r.fumbledBit ? '<span class="side sell">fumbled</span>' : '<span class="side buy">steady</span>') : r.action) },
      { k: 'f', label: 'Fumbled after', num: true, v: (r) => r.fumbled / Math.max(1, r.voters), cell: (r) => `${r.fumbled}/${r.voters}` },
      { k: 't', label: 'Tx', cell: (r) => `<a class="mono" href="${EXPLORER}/tx/${r.tx}" rel="noopener" target="_blank">${short(r.tx)}</a>` },
    ], [], { sort: 'b', empty: 'No moves yet.' });
    $('.panel-head .seg', v).onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; $$('.panel-head .seg button', v).forEach((x) => x.setAttribute('aria-pressed', x === b)); paint(); };
    function paint() {
      if (!d) return;
      const right = d.voters && d.fumbled * 2 < d.voters;
      setK('v-1', !d.token ? '<span class="dim">at launch</span>' : d.voters ? `<span class="${right ? 'ok' : 'bad'}">${right ? 'right' : 'wrong'}</span>` : '<span class="dim small">no voters yet</span>');
      setK('v-2', num(d.voters)); setK('v-3', num(d.fumbled)); setK('v-4', num(d.moves));
      const share = d.voters ? d.fumbled / d.voters : 0;
      $('#v-meter').innerHTML = `<div class="bar"><i style="--p:${share}"></i><span class="half" title="Half"></span></div><p class="dim">${d.voters ? `${d.fumbled} of ${d.voters} fumbled (${(share * 100).toFixed(1)}%). ${right ? `${Math.ceil(d.voters / 2) - d.fumbled} more and the group turns wrong.` : 'Half or more fumbled: the group answer is wrong.'}` : 'Nobody has joined yet.'}</p>`;
      const bits = Object.entries(d.bits || {});
      $('#v-grid').innerHTML = bits.length ? bits.map(([a, b]) => `<a href="#/wallet?a=${a}" class="${b ? 'is-f' : ''}" title="${traits(a).name}: ${b ? 'fumbled' : 'steady'}">${fumbleSVG(a, { size: 48, state: b ? 'wrong' : 'ok' })}</a>`).join('') : '<p class="none span">The first holder to join sits here.</p>';
      tt.set((d.events || []).filter((r) => kind === 'all' || r.action === kind));
      $('#v-c').innerHTML = `<div><dt>Address</dt><dd class="mono">${short(d.address)} <button type="button" class="link" data-copy="${d.address}">Copy</button></dd></div><div><dt>Token</dt><dd class="mono">${d.token ? short(d.token) : 'set at launch'}</dd></div><div><dt>Source</dt><dd><a href="https://repo.sourcify.dev/contracts/full_match/4663/${d.address}/" rel="noopener" target="_blank">Sourcify</a> · <a href="${EXPLORER}/address/${d.address}" rel="noopener" target="_blank">Explorer</a></dd></div><div><dt>Read at</dt><dd>block ${num(d.lastBlock)}</dd></div>`;
      setAt(d.lastBlock);
      mine();
    }
    function mine() {
      const a = connected || prefs.wallet;
      const acts = $('#v-acts');
      if (!d?.token) { $('#v-me').innerHTML = '<p class="dim">The vote opens when the token is live.</p>'; acts.innerHTML = ''; return; }
      if (!a) { $('#v-me').innerHTML = '<p class="dim">Connect a wallet that holds to join, then flip your bit whenever you like. Each move is one small transaction you sign.</p>'; acts.innerHTML = '<button type="button" class="btn solid" data-act="connect">Connect wallet</button>'; return; }
      const bit = d.bits?.[a];
      $('#v-me').innerHTML = `<div class="me">${fumbleSVG(a, { size: 64, state: bit === 1 ? 'wrong' : 'ok' })}<div><h3>${traits(a).name}</h3><p class="dim">${bit == null ? 'Not in the vote yet.' : bit ? 'Your bit: fumbled.' : 'Your bit: steady.'}</p></div></div>`;
      acts.innerHTML = !connected ? '<button type="button" class="btn solid" data-act="connect">Connect to sign</button>' : bit == null ? '<button type="button" class="btn solid" data-act="join">Join as steady</button>' : `<button type="button" class="btn solid" data-act="flip">${bit ? 'Flip back to steady' : 'Fumble my bit'}</button>`;
    }
    async function act(kind, arg) {
      $('.msg', v).textContent = '';
      try {
        if (kind === 'connect') { await connect(); mine(); return; }
        const data = kind === 'join' ? '0xb688a363' : kind === 'flip' ? '0xcde4efa9' : `0x91f2700a${arg.slice(2).toLowerCase().padStart(64, '0')}`;
        const tx = await sendTx(d.address, data);
        toast(`Sent ${short(tx)}. Waiting for the chain…`);
        setTimeout(load, 4000);
      } catch (e) { $('.msg', v).textContent = e.message; }
    }
    v.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy, 'Address copied'); });
    $('#v-drop').onsubmit = (e) => { e.preventDefault(); const a = $('#v-da').value.trim(); if (!isAddress(a)) { $('.msg', v).textContent = 'Enter a wallet address: 0x followed by 40 characters.'; return; } if (d?.bits?.[a.toLowerCase()] == null) { $('.msg', v).textContent = 'That wallet is not in the vote.'; return; } act('drop', a); };
    async function load() {
      try { const r = await get('/api/vote'); if (!r.live) { $('#v-grid').innerHTML = ''; $('#v-meter').innerHTML = empty('The contract is not connected to this site yet.'); return; } d = r; paint(); if (r.error) toast(r.error, 'bad'); }
      catch { $('#v-meter').innerHTML = err('The vote did not load.'); }
    }
    every(8000, load);
  },


  // 08 ---------------------------------------------------------------
  async market(v) {
    v.innerHTML = `${head(0, 'Market', 'Price and trades of the token on Pons, built from every trade the server has read.')}
      <dl class="kpis">${kpi('m-1', 'Price', 'Pons', 'Pons price in USD')}${kpi('m-2', 'Market cap', 'Pons', 'From the Pons public API')}${kpi('m-3', '24h volume', 'Pons', 'Sum of trades in the last 24 hours')}${kpi('m-4', '24h trades', 'Pons', 'Buys / sells, and distinct traders')}</dl>
      <div class="work"><div class="col"><section class="panel"><div class="panel-head"><h2>Price, last trades</h2><span class="hud" id="m-chg"></span></div><div id="m-line"><span class="sk h200"></span></div></section>
        <section class="panel"><div class="panel-head"><h2>Volume per hour</h2><span class="hud"><i class="key buy"></i>buys <i class="key sell"></i>sells</span></div><div id="m-bars"><span class="sk h120"></span></div></section>
        <section class="panel"><div class="panel-head"><h2>Trades</h2><div class="seg" role="group" aria-label="Side">${['all', 'buy', 'sell'].map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === 'all'}">${k}</button>`).join('')}</div></div><div id="m-table" class="table-wrap"><table><tbody>${skRows(6, 5)}</tbody></table></div></section></div>
      <aside class="act"><section class="panel"><h2>Estimate a buy</h2><p class="dim">At the last price, before fees and price impact. Pons shows the exact quote before you sign.</p>
        <label for="m-amt">Spend (ETH)</label><input id="m-amt" type="text" inputmode="decimal" value="0.01" autocomplete="off"><div class="seg quick">${['0.005', '0.01', '0.05', '0.1'].map((x) => `<button type="button" data-amt="${x}">${x}</button>`).join('')}</div>
        <dl class="mini" id="m-est"></dl><a class="btn solid" id="m-buy" hidden rel="noopener" target="_blank">Buy on Pons</a><p class="msg" role="alert"></p></section></aside></div>`;
    let d = null, side = 'all';
    const tt = table($('#m-table'), [
      { k: 't', label: 'Time', num: true, v: (r) => r.ts, cell: (r) => `${hhmm(r.ts)} UTC` },
      { k: 's', label: 'Side', v: (r) => r.side, cell: (r) => `<span class="side ${r.side}">${r.side}</span>` },
      { k: 'a', label: 'Tokens', num: true, v: (r) => r.tokens, cell: (r) => big(r.tokens) },
      { k: 'q', label: 'ETH', num: true, v: (r) => r.quote, cell: (r) => eth(r.quote) },
      { k: 'w', label: 'Trader', cell: (r) => `<a class="mono" href="#/wallet?a=${r.trader}">${short(r.trader)}</a>` },
    ], [], { sort: 't', empty: 'No trades yet.' });
    $('.panel-head .seg', v).onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; side = b.dataset.k; $$('.panel-head .seg button', v).forEach((x) => x.setAttribute('aria-pressed', x === b)); if (d) tt.set(d.recent.filter((r) => side === 'all' || r.side === side)); };
    const est = () => {
      const amt = Number($('#m-amt').value);
      if (!d?.launched) { $('#m-est').innerHTML = '<div><dt>Status</dt><dd>Opens at launch</dd></div>'; return; }
      if (!(amt > 0) || amt > 100) { $('.msg', v).textContent = 'Enter an amount above 0 and up to 100 ETH.'; $('#m-est').innerHTML = ''; return; }
      $('.msg', v).textContent = '';
      const last = d.prices.at(-1)?.p;
      $('#m-est').innerHTML = last ? `<div><dt>Last price</dt><dd>${last.toExponential(3)} ETH</dd></div><div><dt>About</dt><dd>${big(amt / last)} tokens</dd></div><div><dt>In USD</dt><dd>${d.quoteUsd ? usd(amt * d.quoteUsd) : '—'}</dd></div>` : '<div><dt>Status</dt><dd>No trades yet</dd></div>';
    };
    $('#m-amt').oninput = est;
    $('.quick', v).onclick = (e) => { const b = e.target.closest('[data-amt]'); if (b) { $('#m-amt').value = b.dataset.amt; est(); } };
    every(refreshMs(), async () => {
      try {
        d = await get('/api/market');
        if (!d.launched) {
          ['m-1', 'm-2', 'm-3', 'm-4'].forEach((id) => setK(id, '<span class="dim">at launch</span>'));
          $('#m-line').innerHTML = empty('The market opens at launch. Price and trades appear here from the first block.');
          $('#m-bars').innerHTML = ''; $('#m-table').innerHTML = empty('No trades before launch.'); est(); return;
        }
        setK('m-1', d.priceUsd != null ? `$${d.priceUsd < 0.01 ? d.priceUsd.toExponential(3) : d.priceUsd.toFixed(4)}` : '—');
        setK('m-2', usd(d.marketCapUsd)); setK('m-3', d.day.volumeUsd != null ? usd(d.day.volumeUsd) : `${eth(d.day.volume)} ETH`);
        setK('m-4', `${num(d.day.buys)} / ${num(d.day.sells)} <span class="dim small">${num(d.day.traders)} traders</span>`);
        $('#m-chg').textContent = d.day.change != null ? `${d.day.change >= 0 ? '+' : ''}${d.day.change.toFixed(2)}% in 24h` : '';
        $('#m-line').innerHTML = lineChart(d.prices.map((x) => ({ t: x.t, v: x.p })));
        $('#m-bars').innerHTML = bars(d.hours);
        tt.set(d.recent.filter((r) => side === 'all' || r.side === side));
        const s = latest()?.[0];
        if (s?.buyUrl) { $('#m-buy').hidden = false; $('#m-buy').href = s.buyUrl; $('#m-buy').textContent = `Buy $${s.symbol || ''} on Pons`; }
        setAt(s?.chain?.block); est();
        if (d.error) toast(d.error, 'bad');
      } catch { $('#m-line').innerHTML = err('Market data did not load.'); }
    });
  },

  // 09 ---------------------------------------------------------------
  async proof(v) {
    v.innerHTML = `${head(0, 'Proof', 'Where every number comes from, and how to check it without trusting this site.')}
      <dl class="kpis">${kpi('p-1', 'Chain', 'RPC', 'Robinhood Chain mainnet')}${kpi('p-2', 'Holder index at', 'chain', 'Last block the holder index has read')}${kpi('p-3', 'RPC latency', 'RPC', 'Time for the last eth_getBlock call from the server')}${kpi('p-4', 'Rules', 'code', 'Fumble Check rules, shared by server and site')}</dl>
      <div class="work"><div class="col"><section class="panel"><h2>Endpoints</h2><div class="table-wrap"><table><thead><tr><th scope="col">Endpoint</th><th scope="col">What it returns</th><th scope="col">Status</th></tr></thead><tbody id="p-eps"></tbody></table></div></section>
        <section class="panel"><h2>The 17 rules</h2><div class="table-wrap"><table><thead><tr><th scope="col">No.</th><th scope="col">Group</th><th scope="col">Passes when</th></tr></thead><tbody>${RULES.map((r, i) => `<tr><td data-l="No.">${i + 1}</td><td data-l="Group">${r.group}</td><td data-l="Passes when">${r.label}</td></tr>`).join('')}</tbody></table></div></section></div>
      <aside class="act"><section class="panel"><h2>Token</h2><dl class="mini" id="p-token"></dl></section>
        <section class="panel"><h2>Limits</h2><ul class="plain"><li>A verdict is a first look, not a safety guarantee or advice.</li><li>The grid is a visualisation. Nothing runs on a quantum computer.</li><li>Nothing is paid to holders.</li><li>Source: <a href="https://github.com/fumbleslab/thefumbles" rel="noopener" target="_blank">GitHub</a> (MIT).</li><li>Reading needs no wallet. Only the Group answer room asks you to sign, and only when you press its button.</li></ul><a class="btn" href="/docs/#proof">Full proof in the docs</a></section></aside></div>`;
    const eps = [['/api/state', 'Token, holder count, chain head'], ['/api/holders', 'Every holder wallet with balance and grid number'], ['/api/market', 'Price series, hourly volume, recent trades'], ['/api/activity', 'Merged feed of trades, new Fumbles and checks'], ['/api/checks', 'Stored verdicts and patrol status'], ['/api/vote', 'FumbleVote: counts, every bit and every move'], ['/api/wallet?a=0x…', 'One wallet: balance, rank, trades'], ['/api/check?ca=0x…', 'Run Fumble Check on a Pons token']];
    const voteRow = (s) => (!s ? '…' : s.vote?.address ? `${short(s.vote.address)} <a href="https://repo.sourcify.dev/contracts/full_match/4663/${s.vote.address}/" rel="noopener" target="_blank">Sourcify</a>` : 'Not connected');
    every(30_000, async () => {
      const s = latest()?.[0] ?? await get('/api/state').catch(() => null);
      setK('p-1', 'Robinhood · 4663'); setK('p-2', s?.holders.lastBlock ? num(s.holders.lastBlock) : '<span class="dim">at launch</span>');
      setK('p-3', s?.chain?.latencyMs != null ? `${s.chain.latencyMs} ms` : '—'); setK('p-4', String(RULES.length));
      $('#p-token').innerHTML = s?.launched ? `<div><dt>Contract</dt><dd class="mono">${short(s.token)} <button type="button" class="link" data-copy="${s.token}">Copy</button></dd></div><div><dt>Explorer</dt><dd><a href="${EXPLORER}/token/${s.token}" rel="noopener" target="_blank">Open</a></dd></div><div><dt>Pons</dt><dd><a href="${s.buyUrl}" rel="noopener" target="_blank">Open</a></dd></div><div><dt>FumbleVote</dt><dd class="mono">${voteRow(s)}</dd></div>` : `<div><dt>Contract</dt><dd>At launch</dd></div><div><dt>FumbleVote</dt><dd class="mono">${voteRow(s)}</dd></div>`;
      const rows = await Promise.all(eps.map(async ([p, what]) => { if (p.includes('0x…')) return [p, what, '<span class="dim">needs an address</span>']; const t0 = performance.now(); try { const r = await fetch(p); return [p, what, `<span class="${r.ok ? 'ok' : 'bad'}">${r.status} · ${Math.round(performance.now() - t0)} ms</span>`]; } catch { return [p, what, '<span class="bad">no answer</span>']; } }));
      $('#p-eps').innerHTML = rows.map(([p, what, st]) => `<tr><td data-l="Endpoint">${p.includes('0x…') ? `<code>${p}</code>` : `<a href="${p}" target="_blank"><code>${p}</code></a>`}</td><td data-l="Returns">${what}</td><td data-l="Status">${st}</td></tr>`).join('');
      setAt(s?.chain?.block);
    });
    v.addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy, 'Contract copied'); });
  },

  // 10 ---------------------------------------------------------------
  async roadmap(v) {
    const live = [['Fumble Check', '17 rules on any Pons token, majority verdict, card and share link.'], ['Patrol', 'The server checks every fresh Pons launch by itself.'], ['The wire', 'Every check in one stream now; trades, new Fumbles and bit flips join at launch.'], ['My Fumble', 'Any wallet gets its Fumble and card now; balance, rank and trades fill at launch.'], ['Noise lab', 'Exact binomial math with a random trial.'], ['Maker and gallery', 'Draw the Fumble of any wallet or word, save it as SVG.'], ['Telegram bot', '@fumbleslabbot: send a token address or ticker, get the 17 votes back.']];
    const launchItems = [['Holder grid and scoreboard', 'From Transfer events on Robinhood Chain.'], ['Market', 'Price line, hourly volume and trades from Pons.']];
    if (latest()?.[0]?.launched) live.push(...launchItems);
    const vote = latest()?.[0]?.vote;
    const voteItem = ['Group answer on-chain', 'FumbleVote on Robinhood Chain: each holder wallet flips its own bit, the majority is the answer.'];
    if (vote?.token) live.push(voteItem);
    const planned = [...(latest()?.[0]?.vote?.token ? [] : [voteItem]), ['Watchlist alerts', 'Get told when a token you watch changes verdict.'], ['Rule history', 'See how one token’s verdict moved over its first day.']];
    v.innerHTML = `${head(0, 'Roadmap', 'What runs today and what is planned. Nothing here has a date.')}
      <div class="road"><section class="panel"><h2><span class="pill ok">Live</span></h2><ul class="plain">${live.map(([a, b]) => `<li><b>${a}</b><span class="dim">${b}</span></li>`).join('')}</ul></section>
      ${latest()?.[0]?.launched ? '' : `<section class="panel"><h2><span class="pill">At launch</span></h2><ul class="plain">${launchItems.map(([a, b]) => `<li><b>${a}</b><span class="dim">${b}</span></li>`).join('')}</ul><p class="dim">Built and running. They show data once $FUMBLES exists.</p></section>`}
      <section class="panel"><h2><span class="pill">Planned</span></h2><ul class="plain">${planned.map(([a, b]) => `<li><b>${a}</b><span class="dim">${b}</span></li>`).join('')}</ul></section></div>`;
    setAt(latest()?.[0]?.chain?.block);
  },

  // 11 ---------------------------------------------------------------
  async settings(v) {
    v.innerHTML = `${head(0, 'Settings', 'Stored in this browser only.')}
      <div class="road"><section class="panel"><h2>Display</h2>
        <label class="row"><span>Refresh every</span><select id="s-r">${[10, 15, 30, 60].map((s) => `<option value="${s}" ${prefs.refresh === s ? 'selected' : ''}>${s} seconds</option>`).join('')}</select></label>
        <label class="row"><span>Animations</span><input type="checkbox" id="s-m" ${prefs.motion ? 'checked' : ''}></label></section>
      <section class="panel"><h2>Wallet</h2><p class="dim" id="s-w">${prefs.wallet ? `Saved: <span class="mono">${short(prefs.wallet)}</span>` : 'No wallet saved.'}</p><div class="stack"><button type="button" class="btn" id="s-clear" ${prefs.wallet ? '' : 'disabled'}>Forget saved wallet</button><button type="button" class="btn" id="s-reset">Reset all settings</button></div></section></div>`;
    $('#s-r').onchange = (e) => { prefs.refresh = Number(e.target.value); savePrefs(); startPolling(refreshMs()); toast(`Refreshing every ${prefs.refresh} s`); };
    $('#s-m').onchange = (e) => { prefs.motion = e.target.checked; savePrefs(); document.body.classList.toggle('still', !prefs.motion); toast(prefs.motion ? 'Animations on' : 'Animations off'); };
    $('#s-clear').onclick = (e) => { prefs.wallet = ''; savePrefs(); $('#s-w').textContent = 'No wallet saved.'; e.target.disabled = true; toast('Wallet forgotten'); };
    $('#s-reset').onclick = () => { localStorage.removeItem('fumbles.prefs'); Object.assign(prefs, { refresh: 15, motion: !reduced, wallet: '' }); startPolling(refreshMs()); toast('Settings reset'); route(); };
    setAt(latest()?.[0]?.chain?.block);
  },
};

// ---------- shared bits used by several pages
function feedItem(r, fresh = false) {
  const cls = fresh ? ' class="fresh"' : '';
  if (r.kind === 'trade') return `<li${cls}><span class="ico ${r.side}">${r.side === 'buy' ? '+' : '−'}</span><span><a class="mono" href="#/wallet?a=${r.who}">${short(r.who)}</a> ${r.side === 'buy' ? 'bought' : 'sold'} ${big(r.amount)} for ${eth(r.quote)} ETH</span><a class="t" href="${EXPLORER}/tx/${r.tx}" rel="noopener" target="_blank">${ago(r.ts)}</a></li>`;
  if (r.kind === 'join') return `<li${cls}><span class="ico join">${fumbleSVG(r.who, { size: 22 })}</span><span>${traits(r.who).name} joined as Fumble #${r.number}</span><span class="t" title="Approximate, from the block number">≈${ago(r.ts)}</span></li>`;
  if (r.kind === 'vote') return `<li${cls}><span class="ico join">${fumbleSVG(r.who, { size: 22, state: r.fumbledBit === 1 ? 'wrong' : 'ok' })}</span><span>${traits(r.who).name} ${r.action === 'joined' ? 'joined the group answer' : r.action === 'dropped' ? 'was dropped after selling' : r.fumbledBit ? 'fumbled their bit' : 'flipped back to steady'} · ${r.fumbled}/${r.voters} fumbled</span><a class="t" href="${EXPLORER}/tx/${r.tx}" rel="noopener" target="_blank">${ago(r.ts)}</a></li>`;
  return `<li${cls}><span class="ico ${r.verdict}">✓</span><span>${r.source === 'patrol' ? 'Patrol' : r.source === 'telegram' ? 'Telegram' : 'A visitor'} checked <a href="#/check?ca=${r.address}">${esc(r.symbol)}</a>: <b class="vd ${r.verdict}">${VERDICTS[r.verdict].title}</b> ${r.yes}/${r.yes + r.no}</span><span class="t">${ago(r.ts)}</span></li>`;
}

function bench(el) {
  const draw = (rows) => { el.innerHTML = Array.from({ length: 17 }, (_, i) => { const r = rows?.[i]; return `<span title="${r ? `Seat ${i + 1}: Fumble #${r.joined}` : `Seat ${i + 1}: open`}">${fumbleSVG(r ? r.address : `seat-${i}`, { size: 34 })}</span>`; }).join(''); };
  draw(null);
  watch(async (s) => { if (s?.launched && s.holders.count && el.isConnected) { try { draw((await get('/api/holders')).rows); } catch {} } });
}

/** calls fn(state, holdersOrNull) whenever state arrives */
function holderLoop(fn) {
  let busy = false;
  const run = async (s, e) => {
    if (busy) return;
    if (!s) { if (e) $('#view').querySelector('.col').insertAdjacentHTML('afterbegin', err('Live data is offline. It retries on its own.')); return; }
    busy = true;
    try { fn(s, s.launched && !s.holders.indexing ? await get('/api/holders') : null); setAt(s.holders.lastBlock || s.chain?.block); }
    catch { fn(s, null); }
    finally { busy = false; }
  };
  watch(run);
}

// ---------- shell
let connected = '';
$('#brand-mark').innerHTML = fumbleSVG('mark-5', { size: 34, title: 'The Fumbles' });
const dock = $('#dock');
function drawDock() {
  dock.innerHTML = PAGES.filter((p) => !p.bar && available(p)).map((p) => `<a href="#/${p.id}" data-id="${p.id}"${p.id === pageId ? ' aria-current="page"' : ''}>${icon(p.icon)}<span class="lbl">${p.title}</span>${p.badge ? '<i class="new" aria-label="new"></i>' : ''}</a>`).join('');
}
let dockSig = '';

function go(path) { location.hash = `#/${path}`; }
function parse() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [id, qs] = raw.split('?');
  const legacy = new URLSearchParams(location.search);
  const q = new URLSearchParams(qs || '');
  if (!q.get('ca') && legacy.get('ca')) q.set('ca', legacy.get('ca'));
  return { id: VIEWS[id] ? id : legacy.get('ca') ? 'check' : 'home', q };
}
let current = '';
async function route() {
  const { id, q } = parse();
  timers.forEach(clearInterval); timers = []; offs.forEach((f) => f()); offs = [];
  const page = PAGES.find((p) => p.id === id);
  pageNo = PAGES.indexOf(page) + 1; pageId = id;
  document.title = `${page.title} · The Fumbles`;
  $('#room-chip').innerHTML = `<span class="hud">Room ${String(pageNo).padStart(2, '0')}</span> ${page.title}`;
  drawDock();
  $$('.bar-links a').forEach((a) => (a.dataset.id === id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const v = $('#view');
  v.innerHTML = '';
  v.classList.remove('in'); void v.offsetWidth; v.classList.add('in');
  chainPop(false);
  await VIEWS[id](v, q);
  if (current && current !== id) v.focus({ preventScroll: true });
  current = id;
  scrollTo({ top: 0 });
  $('#dock [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
addEventListener('hashchange', route);
$('#view').addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) route(); });

// chain chip in the corner
const chainBtn = $('#chain-btn'), chainBox = $('#chain-pop');
function chainPop(open) { chainBox.hidden = !open; chainBtn.setAttribute('aria-expanded', String(open)); }
chainBtn.onclick = () => chainPop(chainBox.hidden);
let lastX = '';
onState((s, e) => {
  $('#live-dot').className = `dot ${e ? 'bad' : s?.chain?.ok ? 'ok' : 'warn'}`;
  $('#live-text').textContent = s ? `4663 · #${s.chain?.block ? num(s.chain.block) : '—'}` : e ? 'offline · retrying' : 'Connecting…';
  $('#cb-block').textContent = s?.chain?.block ? num(s.chain.block) : '—';
  $('#cb-rpc').innerHTML = s?.chain?.ok ? `<span class="pill ok">ok · ${s.chain.latencyMs} ms</span>` : `<span class="pill bad">${e ? 'offline' : 'retrying'}</span>`;
  if (s?.launched) {
    $('#side-ca').textContent = short(s.token); $('#side-copy').hidden = false; $('#side-copy').onclick = () => copy(s.token, 'Contract copied');
    $('#bar-buy').hidden = false; $('#bar-buy').href = s.buyUrl; $('#bar-buy').textContent = `Buy $${s.symbol || ''}`;
  }
  if (s?.x && s.x !== lastX) { lastX = s.x; $('#bar-x').hidden = false; $('#bar-x').href = s.x; }
  const sig = PAGES.filter(available).map((p) => p.id).join();
  if (sig !== dockSig) { dockSig = sig; drawDock(); }
});
function tick() { const c = $('#clock'); if (c) c.textContent = `${new Date().toISOString().slice(11, 19)} UTC`; }
setInterval(tick, 1000); tick();

// wallet: reading the address needs no signature; only Group answer moves ask the wallet to sign
const RH = { chainId: '0x1237', chainName: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://robinhood-rpc.publicnode.com'], blockExplorerUrls: [EXPLORER] };
async function connect() {
  if (!window.ethereum) throw new Error('No wallet found in this browser. Paste an address on My Fumble instead.');
  try {
    const [a] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    connected = a.toLowerCase(); prefs.wallet = connected; savePrefs();
    $('#connect').textContent = short(connected);
    toast('Wallet connected. Nothing is signed until you press a vote button.');
    return connected;
  } catch { throw new Error('Connection was cancelled.'); }
}
async function sendTx(to, data) {
  if (!connected) await connect();
  try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: RH.chainId }] }); }
  catch (e) { if (e.code === 4902) await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [RH] }); else throw new Error('Switch the wallet to Robinhood Chain first.'); }
  try { return await window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from: connected, to, data }] }); }
  catch (e) { throw new Error(e.code === 4001 ? 'You cancelled the transaction.' : (e.message || 'The wallet refused the transaction.').slice(0, 140)); }
}
$('#connect').onclick = async () => {
  if (connected) { go(`wallet?a=${connected}`); return; }
  try { await connect(); go(`wallet?a=${connected}`); } catch (e) { toast(e.message, 'bad'); if (!window.ethereum) go('wallet'); }
};

// ⌘K palette
const pal = $('#palette'), pin = $('#pal-input'), plist = $('#pal-list');
let items = [], sel = 0;
function palItems(text) {
  const t = text.trim();
  const out = [];
  if (isAddress(t)) out.push({ label: `Check token ${short(t)}`, run: () => go(`check?ca=${t}`) }, { label: `Open wallet ${short(t)}`, run: () => go(`wallet?a=${t}`) });
  PAGES.filter((p) => available(p) && (!t || p.title.toLowerCase().includes(t.toLowerCase()))).forEach((p) => out.push({ label: `Go to ${p.title}`, run: () => go(p.id) }));
  if (!t || 'docs'.includes(t.toLowerCase())) out.push({ label: 'Open the docs', run: () => { location.href = '/docs/'; } });
  return out;
}
function drawPal() { plist.innerHTML = items.length ? items.map((it, i) => `<li role="option" aria-selected="${i === sel}" data-i="${i}">${esc(it.label)}</li>`).join('') : '<li class="none">No match. Paste a full 0x address to check it.</li>'; }
function openPal() { pal.hidden = false; pin.value = ''; items = palItems(''); sel = 0; drawPal(); pin.focus(); }
function closePal() { pal.hidden = true; }
$$('[data-palette]').forEach((b) => { b.onclick = openPal; });
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal.hidden ? openPal() : closePal(); }
  if (e.key === 'Escape') { closePal(); chainPop(false); }
});
pin.oninput = () => { items = palItems(pin.value); sel = 0; drawPal(); };
pin.onkeydown = (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); drawPal(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); drawPal(); }
  if (e.key === 'Enter' && items[sel]) { closePal(); items[sel].run(); }
};
plist.onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) { closePal(); items[Number(li.dataset.i)].run(); } };
pal.onclick = (e) => { if (e.target === pal) closePal(); };

document.body.classList.toggle('still', !prefs.motion);
startPolling(refreshMs());
// legacy links (#check, #grid, #lab, ?ca=) land on the new routes
if (/^#(check|grid|lab|board|mine)$/.test(location.hash)) history.replaceState(null, '', `#/${{ mine: 'wallet' }[location.hash.slice(1)] || location.hash.slice(1)}${location.search ? `?${location.search.slice(1)}` : ''}`);
route();
