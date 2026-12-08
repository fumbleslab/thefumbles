// The Fumbles API + static server.
// Before launch: no token configured, every holder view says so. After launch: set config.json
// { "token": "0x…" } (or TOKEN env) and restart; the launch time and start block are looked up.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http as rpc } from 'viem';
import { createHolders } from './holders.mjs';
import { createChecker, createLaunchIndex } from './check.mjs';
import { createHead, createTrades, createPatrol } from './live.mjs';
import { createVote } from './vote.mjs';
import { createBot } from './bot.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8799);
const DIST = path.resolve(dir, '../dist');
const DATA = process.env.DATA_DIR || path.resolve(dir, 'data');
const RPC = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';

let cfg = {};
try { cfg = JSON.parse(readFileSync(path.join(dir, 'config.json'), 'utf8')); } catch {}
const TOKEN = (process.env.TOKEN || cfg.token || '').toLowerCase() || null;
if (TOKEN && !/^0x[0-9a-f]{40}$/.test(TOKEN)) throw new Error('config token is not an address');

const pub = createPublicClient({ transport: rpc(RPC, { timeout: 20_000, retryCount: 3, retryDelay: 500, batch: { batchSize: 20, wait: 20 } }) });
await mkdir(DATA, { recursive: true });

const index = createLaunchIndex();
const checker = createChecker({ pub, index, file: path.join(DATA, 'checks.json') });
index.sync();
setInterval(index.sync, 120_000);
const head = createHead(pub);
const patrol = createPatrol({ checker, index, dataDir: DATA });
// after a restart the patrol has not run yet; fall back to its newest stored check
const lastPatrol = () => patrol.last() ?? ((r) => (r ? { address: r.address, at: r.checkedAt, ok: true } : null))(checker.recent().find((c) => c.source === 'patrol'));
const trades = createTrades({ token: TOKEN, dataDir: DATA });
if (TOKEN) { trades.sync(); setInterval(trades.sync, 15_000); }
const VOTE = (process.env.VOTE || cfg.vote || '').toLowerCase() || null;
if (VOTE && !/^0x[0-9a-f]{40}$/.test(VOTE)) throw new Error('config vote is not an address');
const vote = createVote({ pub, address: VOTE, startBlock: process.env.VOTE_BLOCK || cfg.voteBlock || 0, dataDir: DATA });
if (vote) { vote.sync(); setInterval(vote.sync, 8_000); }
const bot = createBot({
  token: process.env.TG_TOKEN || '',
  checker, vote,
  ponsSearch: async (q) => {
    const r = await fetch(`https://ponsfamily.com/api/launches?limit=40&q=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'Mozilla/5.0 (fumble-check)' }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`pons ${r.status}`);
    return (await r.json()).items ?? [];
  },
});
bot?.start();

// 12 checks a minute for each visitor (nginx sends the real address)
const hits = new Map();
function limited(req) {
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress, now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 12;
}

let market = null, marketAt = null, holders = null, bootError = null, launch = null;

async function pons() {
  if (!TOKEN) return null;
  const r = await fetch(`https://ponsfamily.com/api/launches/${TOKEN}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`pons ${r.status}`);
  const j = await r.json();
  return j.item || j.launch || j;
}

async function refreshMarket() {
  try {
    const l = await pons();
    if (!l) return;
    launch = { symbol: l.symbol, name: l.name, createdAt: l.createdAt, block: l.launchedBlock ?? null, supply: l.totalSupply ?? null };
    market = { marketCapUsd: l.marketCapUsd ?? null, volumeUsd: l.volumeUsd ?? null, trades: l.tradeCount ?? null, stage: l.stage ?? null, priceUsd: l.priceUsd ?? null, quoteUsd: l.quoteUsd ?? null, quote: l.quote?.symbol ?? 'ETH' };
    marketAt = new Date().toISOString();
  } catch (e) { console.error('market:', e.message); }
}

/** first block at or after a unix time */
async function blockAt(ts) {
  let lo = 1n, hi = await pub.getBlockNumber();
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const b = await pub.getBlock({ blockNumber: mid });
    if (Number(b.timestamp) < ts) lo = mid + 1n; else hi = mid;
  }
  return lo;
}

async function boot() {
  if (!TOKEN || holders) return;
  try {
    let start = cfg.startBlock;
    if (!start) {
      const l = await pons();
      if (!l?.createdAt) throw new Error('token not found on Pons');
      start = Number(l.launchedBlock ?? l.deployedBlock ?? await blockAt(l.createdAt - 60));
    }
    holders = createHolders({ pub, dataDir: DATA, token: TOKEN, startBlock: start });
    bootError = null;
    await holders.sync();
  } catch (e) { bootError = e.shortMessage || e.message; console.error('boot:', bootError); }
}

const tick = async () => { await boot(); await holders?.sync(); };
tick(); refreshMarket();
setInterval(tick, 20_000);
setInterval(refreshMarket, 30_000);

function state() {
  const list = holders?.list() ?? [];
  return {
    launched: !!TOKEN,
    token: TOKEN,
    symbol: launch?.symbol ?? null,
    launchedAt: launch?.createdAt ? new Date(launch.createdAt * 1000).toISOString() : null,
    chain: { id: 4663, ...head() },
    patrol: { checked: patrol.count(), last: lastPatrol() },
    buyUrl: TOKEN ? `https://ponsfamily.com/launchpad/${TOKEN}` : null,
    x: cfg.x || null,
    telegram: TOKEN ? cfg.telegram || null : null, // TG link only after launch (BRIEF-299)
    bot: cfg.bot || null,
    github: cfg.github || null,
    launchAt: cfg.launchAt || null,
    holders: {
      count: list.length,
      ...(holders ? holders.status() : { updatedAt: null, lastBlock: null, indexing: !!TOKEN, error: bootError ? 'Chain data is not available yet. Retrying.' : null }),
    },
    market: market && { ...market, updatedAt: marketAt },
    vote: vote ? vote.summary() : null,
  };
}

function holderRows() {
  const list = holders?.list() ?? [];
  const total = list.reduce((s, h) => s + BigInt(h.balance), 0n);
  return {
    ...state().holders,
    rows: list.slice(0, 3000).map((h, i) => ({
      address: h.address,
      balance: Number(BigInt(h.balance) / 10n ** 16n) / 100,
      share: total ? Number((BigInt(h.balance) * 1_000_000n) / total) / 10_000 : 0,
      joined: i + 1,
    })),
  };
}

/** unix time of a block, from two known points (launch and head). Approximate, and labelled so. */
function blockTime(n) {
  const h = head();
  if (!launch?.block || !h.block || h.block === launch.block) return null;
  return Math.round(launch.createdAt + ((n - launch.block) * (h.timestamp - launch.createdAt)) / (h.block - launch.block));
}

function marketData() {
  const all = trades.rows(), now = Date.now() / 1000, usdPer = market?.quoteUsd ?? null;
  const day = all.filter((t) => now - t.ts <= 86_400);
  const prices = all.slice(0, 600).reverse().map((t) => ({ t: t.ts, p: t.price, usd: usdPer ? t.price * usdPer : null, side: t.side }));
  const hours = Array.from({ length: 24 }, (_, i) => ({ t: Math.floor(now / 3600) * 3600 - (23 - i) * 3600, buy: 0, sell: 0 }));
  for (const t of day) { const h = hours.find((x) => t.ts >= x.t && t.ts < x.t + 3600); if (h) h[t.side] += t.quote; }
  const first = day.at(-1), last = day[0];
  const vol = day.reduce((a, t) => a + t.quote, 0);
  return {
    launched: !!TOKEN, symbol: launch?.symbol ?? null, quote: market?.quote ?? 'ETH', quoteUsd: usdPer,
    marketCapUsd: market?.marketCapUsd ?? null, priceUsd: market?.priceUsd ?? null, stage: market?.stage ?? null,
    day: { trades: day.length, buys: day.filter((t) => t.side === 'buy').length, sells: day.filter((t) => t.side === 'sell').length, traders: new Set(day.map((t) => t.trader)).size, volume: vol, volumeUsd: usdPer ? vol * usdPer : null, change: first && last && first.price ? ((last.price - first.price) / first.price) * 100 : null },
    prices, hours, recent: all.slice(0, 100),
    total: all.length, ...trades.status(), updatedAt: trades.status().updatedAt ?? marketAt,
  };
}

function activity(kind) {
  const ev = [];
  if (kind === 'all' || kind === 'trades') for (const t of trades.rows().slice(0, 60)) ev.push({ kind: 'trade', side: t.side, who: t.trader, amount: t.tokens, quote: t.quote, ts: t.ts, tx: t.tx });
  if ((kind === 'all' || kind === 'joins') && holders) {
    const list = holders.list();
    list.slice(-60).forEach((h, i) => ev.push({ kind: 'join', who: h.address, number: list.length - Math.min(60, list.length) + i + 1, block: h.block, ts: blockTime(h.block), approx: true }));
  }
  if ((kind === 'all' || kind === 'votes') && vote) for (const v of vote.events().slice(0, 60)) ev.push(v);
  if (kind === 'all' || kind === 'checks') for (const c of checker.recent().slice(0, 60)) ev.push({ kind: 'check', ...c, ts: Date.parse(c.checkedAt) / 1000 });
  return ev.filter((e) => e.ts).sort((a, b) => b.ts - a.ts).slice(0, 80);
}

function wallet(a) {
  const list = holders?.list() ?? [];
  const total = list.reduce((s, h) => s + BigInt(h.balance), 0n);
  const i = list.findIndex((h) => h.address === a);
  const h = list[i];
  const byRank = h ? list.filter((x) => BigInt(x.balance) > BigInt(h.balance)).length + 1 : null;
  const mine = trades.rows().filter((t) => t.trader === a);
  const bought = mine.filter((t) => t.side === 'buy'), sold = mine.filter((t) => t.side === 'sell');
  const sum = (xs, k) => xs.reduce((s, t) => s + t[k], 0);
  const balance = h ? Number(BigInt(h.balance) / 10n ** 16n) / 100 : 0;
  return {
    address: a, launched: !!TOKEN, holding: !!h, balance,
    share: h && total ? Number((BigInt(h.balance) * 1_000_000n) / total) / 10_000 : 0,
    rank: byRank, of: list.length, joined: h ? i + 1 : null, joinedAt: h ? blockTime(h.block) : null,
    valueUsd: market?.priceUsd != null ? balance * market.priceUsd : null,
    trades: { count: mine.length, boughtTokens: sum(bought, 'tokens'), boughtQuote: sum(bought, 'quote'), soldTokens: sum(sold, 'tokens'), soldQuote: sum(sold, 'quote'), rows: mine.slice(0, 50) },
    quote: market?.quote ?? 'ETH', quoteUsd: market?.quoteUsd ?? null,
    lastBlock: holders?.status().lastBlock ?? null,
    vote: vote ? { address: VOTE, bit: vote.bits()[a] ?? null } : null,
  };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.txt': 'text/plain', '.mp4': 'video/mp4', '.webp': 'image/webp', '.xml': 'application/xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json', extra = {}) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra }); res.end(body); };
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, '{"error":"GET only"}');
    if (url.pathname === '/api/state') return send(200, JSON.stringify(state()), undefined, { 'cache-control': 'no-store' });
    if (url.pathname === '/api/holders') return send(200, JSON.stringify(holderRows()), undefined, { 'cache-control': 'no-store' });
    if (url.pathname === '/api/check') {
      const ca = (url.searchParams.get('ca') || '').trim().toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(ca)) return send(400, '{"error":"Enter a token address: 0x followed by 40 characters."}');
      if (limited(req)) return send(429, '{"error":"Too many checks. Wait a minute."}');
      try { return send(200, JSON.stringify(await checker.run(ca)), undefined, { 'cache-control': 'no-store' }); }
      catch (e) {
        if (e.status) return send(e.status, JSON.stringify({ error: e.message }));
        console.error('check:', e.message);
        return send(502, '{"error":"Pons or the chain did not answer. Try again."}');
      }
    }
    if (url.pathname === '/api/vote') {
      if (!vote) return send(200, '{"live":false}', undefined, { 'cache-control': 'no-store' });
      return send(200, JSON.stringify({ live: true, ...vote.summary(), bits: vote.bits(), events: vote.events().slice(0, 100) }), undefined, { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/market') return send(200, JSON.stringify(marketData()), undefined, { 'cache-control': 'no-store' });
    if (url.pathname === '/api/activity') {
      const kind = ['all', 'trades', 'joins', 'votes', 'checks'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'all';
      return send(200, JSON.stringify({ rows: activity(kind), chain: head() }), undefined, { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/wallet') {
      const a = (url.searchParams.get('a') || '').trim().toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(a)) return send(400, '{"error":"Enter a wallet address: 0x followed by 40 characters."}');
      return send(200, JSON.stringify(wallet(a)), undefined, { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/checks') return send(200, JSON.stringify({ rows: checker.recent(), patrol: { checked: patrol.count(), last: lastPatrol() }, indexReady: index.ready() }), undefined, { 'cache-control': 'no-store' });
    if (url.pathname === '/api/recent') return send(200, JSON.stringify({ rows: checker.recent().slice(0, 12) }), undefined, { 'cache-control': 'no-store' });
    if (url.pathname.startsWith('/api/')) return send(404, '{"error":"Not found"}');

    let p = path.normalize(decodeURIComponent(url.pathname));
    if (p.endsWith('/')) p += 'index.html';
    else if (!path.extname(p)) p += '/index.html';
    let file = path.join(DIST, p);
    if (!file.startsWith(DIST + path.sep) || !existsSync(file)) {
      const nf = path.join(DIST, '404.html');
      return send(404, existsSync(nf) ? await readFile(nf) : 'Not found', 'text/html; charset=utf-8');
    }
    send(200, await readFile(file), TYPES[path.extname(file)] || 'application/octet-stream', { 'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  } catch (e) { console.error(e); send(500, '{"error":"Server error"}'); }
}).listen(PORT, '127.0.0.1', () => console.log(`fumbles on :${PORT} token=${TOKEN ?? 'not launched'}`));
