// Fumble Check: 17 small tests on any Pons token, each from public data. The majority decides.
// A test that cannot get its data abstains; it never guesses.
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import https from 'node:https';
import { parseAbiItem } from 'viem';
import { judge, RULES } from '../src/rules.js';

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const ZERO = '0x0000000000000000000000000000000000000000';
const DEAD = '0x000000000000000000000000000000000000dead';
const UA = { 'user-agent': 'Mozilla/5.0 (fumble-check)' };
const SPAN = 50_000n, MAX_CALLS = 100; // about 6 days of blocks at ~10 blocks a second
const DEADLINE = 75_000; // stay under the proxy timeout
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ponsJson(path) {
  const r = await fetch(`https://ponsfamily.com/api/${path}`, { headers: UA, signal: AbortSignal.timeout(15_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`pons ${r.status}`);
  return r.json();
}

// ---- outbound fetch of a token's website. The address comes from a stranger, so only public hosts.
function isPublic(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)));
  }
  return /^[23]/.test(ip) && !ip.toLowerCase().startsWith('2002:') && !ip.toLowerCase().startsWith('2001:0:');
}

export async function fetchSite(url, hops = 0) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || (u.port && u.port !== '443') || u.username) throw new Error('only plain https');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => !isPublic(a.address))) throw new Error('not a public host');
  const pin = addrs[0];
  const res = await new Promise((resolve, reject) => {
    const req = https.get(u, {
      headers: UA, timeout: 8000,
      lookup: (_h, o, cb) => (o?.all ? cb(null, [pin]) : cb(null, pin.address, pin.family)),
    }, (r) => {
      let body = '';
      r.setEncoding('utf8');
      r.on('data', (d) => { body += d; if (body.length > 400_000) { r.destroy(); resolve({ status: r.statusCode, headers: r.headers, body }); } });
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body }));
      r.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    setTimeout(() => req.destroy(new Error('timeout')), 10_000).unref();
  });
  if (res.status >= 300 && res.status < 400 && res.headers.location && hops < 3) return fetchSite(new URL(res.headers.location, u).href, hops + 1);
  return res;
}

// ---- recent launches, for "how many tokens has this creator made lately"
export function createLaunchIndex(days = 7) {
  const seen = new Map();
  let complete = false, busy = false;
  async function sync() {
    if (busy) return;
    busy = true;
    try {
      const cut = Date.now() / 1000 - days * 86400;
      let cursor = '';
      for (let i = 0; i < 150; i++) {
        const d = await ponsJson(`launches?protocol=v2&sort=newest&limit=40${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        let fresh = 0;
        for (const l of d.items) { if (!seen.has(l.address)) fresh++; seen.set(l.address, { deployer: l.deployer, createdAt: l.createdAt, symbol: l.symbol }); }
        cursor = d.nextCursor;
        if (!cursor || d.items.at(-1)?.createdAt < cut || (complete && fresh === 0)) break;
        await sleep(150);
      }
      complete = true;
      for (const [a, l] of seen) if (l.createdAt < cut) seen.delete(a);
    } catch (e) { console.error('launch index:', e.message); }
    finally { busy = false; }
  }
  const others = (deployer, address) => (complete ? [...seen].filter(([a, l]) => a !== address && l.deployer === deployer).length : null);
  /** launches created between `older` and `newer` seconds ago, newest first */
  const between = (newer, older) => {
    const now = Date.now() / 1000;
    return [...seen].filter(([, l]) => now - l.createdAt >= newer && now - l.createdAt <= older).sort((a, b) => b[1].createdAt - a[1].createdAt).map(([a, l]) => ({ address: a, ...l }));
  };
  return { sync, others, between, ready: () => complete, size: () => seen.size };
}

async function transfers(pub, token, fromBlock) {
  const head = await pub.getBlockNumber();
  if ((head - fromBlock) / SPAN >= BigInt(MAX_CALLS)) return null; // too old to replay on demand
  const ranges = [];
  for (let from = fromBlock; from <= head; from += SPAN) ranges.push([from, from + SPAN - 1n < head ? from + SPAN - 1n : head]);
  const out = [];
  // four ranges at a time; the RPC answers 429 when pushed harder, so each range retries with a pause
  for (let i = 0; i < ranges.length; i += 4) {
    const parts = await Promise.all(ranges.slice(i, i + 4).map(async ([from, to]) => {
      for (let tries = 0; ; tries++) {
        try { return await pub.getLogs({ address: token, event: TRANSFER, fromBlock: from, toBlock: to }); }
        catch (e) { if (tries >= 4) throw e; await sleep(800 * (tries + 1)); }
      }
    }));
    for (const p of parts) out.push(...p);
    if (out.length > 150_000) return null;
  }
  return out;
}

/** balances of wallets (contracts left out) plus what the creator and the first buyers did */
async function holdings(pub, launch) {
  const token = launch.address.toLowerCase(), creator = launch.deployer.toLowerCase();
  const start = BigInt(launch.launchedBlock);
  const logs = await transfers(pub, token, start);
  if (!logs) return null;
  const bal = new Map(), early = new Set(), gifted = new Set();
  const codes = new Map();
  for (const l of logs) {
    const f = l.args.from.toLowerCase(), t = l.args.to.toLowerCase(), v = l.args.value;
    if (f !== ZERO) bal.set(f, (bal.get(f) ?? 0n) - v);
    bal.set(t, (bal.get(t) ?? 0n) + v);
    if (v > 0n && l.blockNumber <= start + 30n) early.add(t); // about the first three seconds
    if (v > 0n && f === creator && t !== DEAD && t !== ZERO) gifted.add(t);
  }
  const candidates = [...bal].filter(([a, b]) => b > 0n && a !== ZERO && a !== DEAD).sort((x, y) => (y[1] > x[1] ? 1 : -1));
  const isContract = async (a) => {
    if (!codes.has(a)) { const c = await pub.getCode({ address: a }); codes.set(a, !!c && c !== '0x' && !c.startsWith('0xef0100')); }
    return codes.get(a);
  };
  // classify the biggest 80 plus early and gifted addresses; the long tail is wallets for counting purposes
  const need = [...new Set([...candidates.slice(0, 80).map(([a]) => a), ...[...early].slice(0, 60), ...[...gifted].slice(0, 40)])];
  for (let i = 0; i < need.length; i += 8) await Promise.all(need.slice(i, i + 8).map(isContract));
  const wallets = candidates.filter(([a]) => !codes.get(a));
  const supply = BigInt(Math.round(launch.totalSupply)) * 10n ** BigInt(launch.decimals);
  const share = (v) => Number((v * 100_000n) / supply) / 1000;
  return {
    wallets: wallets.length,
    top1: wallets.length ? share(wallets[0][1]) : 0,
    top10: share(wallets.slice(0, 10).reduce((s, [, b]) => s + b, 0n)),
    creator: share(bal.get(creator) > 0n ? bal.get(creator) : 0n),
    early: share([...early].reduce((s, a) => s + (codes.get(a) === false && a !== creator && bal.get(a) > 0n ? bal.get(a) : 0n), 0n)),
    gifted: [...gifted].filter((a) => codes.get(a) === false).length,
  };
}

async function twins(launch, field) {
  const value = String(launch[field] || '').trim().toLowerCase();
  if (!value) return null;
  const d = await ponsJson(`launches?limit=40&q=${encodeURIComponent(value)}`);
  const older = d.items.filter((l) => l.address !== launch.address && String(l[field]).trim().toLowerCase() === value && l.createdAt < launch.createdAt).length;
  // a full page means there may be more matches than we saw
  return older === 0 && d.nextCursor ? null : older;
}

export async function facts(pub, index, address) {
  const launch = await ponsJson(`launches/${address}`);
  if (!launch?.address) return null;
  const soft = (p) => p.catch((e) => { console.error('check:', e.shortMessage || e.message); return null; });
  const [chain, trades, tickerTwins, nameTwins, site] = await Promise.all([
    soft(holdings(pub, launch)),
    soft(ponsJson(`launches/${address}?view=trades&limit=100`)),
    soft(twins(launch, 'symbol')),
    soft(twins(launch, 'name')),
    launch.socials?.website ? fetchSite(launch.socials.website).then((r) => ({ ok: r.status >= 200 && r.status < 300, status: r.status, body: r.body })).catch((e) => ({ ok: false, status: 0, body: '', reason: e.message })) : null,
  ]);
  const items = trades?.items ?? null;
  let traders = null, biggestTrader = null;
  if (items?.length) {
    const by = new Map();
    for (const t of items) by.set(t.trader, (by.get(t.trader) ?? 0) + (t.quoteAmount || 0));
    const total = [...by.values()].reduce((a, b) => a + b, 0);
    traders = by.size;
    biggestTrader = total ? (Math.max(...by.values()) / total) * 100 : null;
  }
  const body = site?.body?.toLowerCase() ?? '';
  const name = String(launch.name).trim().toLowerCase();
  return {
    launch,
    f: {
      wallets: chain?.wallets ?? null, top1: chain?.top1 ?? null, top10: chain?.top10 ?? null,
      creatorShare: chain?.creator ?? null, earlyShare: chain?.early ?? null, gifted: chain?.gifted ?? null,
      taxPct: launch.creatorTaxBps == null ? null : launch.creatorTaxBps / 100,
      tickerTwins, nameTwins,
      creatorOthers: index.others(launch.deployer, launch.address),
      description: (launch.description || '').trim().length,
      website: site ? { ok: site.ok, status: site.status, reason: site.reason } : launch.socials?.website ? null : { missing: true },
      x: launch.socials?.twitter || '',
      siteNames: site?.ok ? body.includes(launch.address.toLowerCase()) || (name.length >= 3 && body.includes(name)) : null,
      minutesSinceTrade: launch.lastTradeAt ? (Date.now() / 1000 - launch.lastTradeAt) / 60 : null,
      traders, biggestTrader,
    },
  };
}

export function createChecker({ pub, index, file }) {
  const cache = new Map(), pending = new Map();
  let recent = [];
  try { recent = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const save = () => { try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(recent)); fs.renameSync(`${file}.tmp`, file); } catch (e) { console.error('history:', e.message); } };
  let running = 0;
  async function run(address, source = 'visitor') {
    const hit = cache.get(address);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    if (pending.has(address)) return pending.get(address);
    if (running >= 3) throw Object.assign(new Error('The Fumbles are busy. Try again in a few seconds.'), { status: 429 });
    running++;
    const job = (async () => {
      const got = await Promise.race([
        facts(pub, index, address),
        sleep(DEADLINE).then(() => { throw Object.assign(new Error('The chain is slow right now. Try again in a minute.'), { status: 504 }); }),
      ]);
      if (!got) throw Object.assign(new Error('Pons has no launch at that address.'), { status: 404 });
      const { launch, f } = got;
      const value = {
        token: { address: launch.address, name: launch.name, symbol: launch.symbol, stage: launch.stage, marketCapUsd: launch.marketCapUsd ?? null, createdAt: launch.createdAt },
        ...judge(f),
        checkedAt: new Date().toISOString(),
      };
      cache.set(address, { at: Date.now(), value });
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      const i = recent.findIndex((r) => r.address === launch.address);
      if (i >= 0) recent.splice(i, 1);
      recent.unshift({ address: launch.address, symbol: launch.symbol, name: launch.name, verdict: value.verdict, yes: value.yes, no: value.no, abstain: value.abstain, flags: value.checks.filter((c) => c.vote === 'no').map((c) => c.id), marketCapUsd: launch.marketCapUsd ?? null, createdAt: launch.createdAt, checkedAt: value.checkedAt, source });
      recent.length = Math.min(recent.length, 300);
      save();
      return value;
    })().finally(() => { running--; pending.delete(address); });
    pending.set(address, job);
    return job;
  }
  return { run, recent: () => recent, size: RULES.length, busy: () => running };
}
