// Live data around the token: chain head, the token's trades on Pons, and a background inspector
// that checks fresh Pons launches so the activity feed moves at any hour.
import fs from 'node:fs';
import path from 'node:path';

const UA = { 'user-agent': 'Mozilla/5.0 (fumbles)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createHead(pub) {
  let head = { block: null, at: null, ok: false, latencyMs: null, timestamp: null };
  async function poll() {
    const t0 = Date.now();
    try {
      const b = await pub.getBlock({ blockTag: 'latest' });
      head = { block: Number(b.number), timestamp: Number(b.timestamp), at: new Date().toISOString(), ok: true, latencyMs: Date.now() - t0 };
    } catch { head = { ...head, ok: false, at: new Date().toISOString() }; }
  }
  poll();
  setInterval(poll, 4000);
  return () => head;
}

/** Trades of one token from the Pons API, newest first, kept on disk. */
export function createTrades({ token, dataDir }) {
  const file = path.join(dataDir, 'trades.json');
  let rows = [], error = null, at = null, busy = false;
  try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  async function page(cursor) {
    const r = await fetch(`https://ponsfamily.com/api/launches/${token}?view=trades&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: UA, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`pons ${r.status}`);
    return r.json();
  }
  async function sync() {
    if (!token || busy) return;
    busy = true;
    try {
      const known = new Set(rows.map((t) => t.id));
      const fresh = [];
      let cursor = '';
      for (let i = 0; i < 60; i++) {
        const d = await page(cursor);
        const items = d.items || [];
        let hit = false;
        for (const t of items) {
          if (known.has(t.id)) { hit = true; continue; }
          fresh.push({ id: t.id, side: t.side, trader: t.trader.toLowerCase(), quote: t.quoteAmount, tokens: t.tokenAmount, price: t.price, ts: t.timestamp, tx: t.txHash, venue: t.venue });
        }
        cursor = d.nextCursor;
        if (hit || !cursor || !items.length) break;
        await sleep(120);
      }
      if (fresh.length) {
        rows = [...fresh, ...rows].sort((a, b) => b.ts - a.ts).slice(0, 20_000);
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(rows));
        fs.renameSync(`${file}.tmp`, file);
      }
      error = null; at = new Date().toISOString();
    } catch (e) { error = e.message; console.error('trades:', e.message); }
    finally { busy = false; }
  }
  return { sync, rows: () => rows, status: () => ({ updatedAt: at, error: error ? 'Pons trades did not load. Showing the last good read.' : null }) };
}

/** Checks one fresh Pons launch at a time: launched 8 to 90 minutes ago, never twice. */
export function createPatrol({ checker, index, dataDir }) {
  const file = path.join(dataDir, 'patrolled.json');
  let done = new Set();
  try { done = new Set(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
  let last = null;
  async function step() {
    if (!index.ready() || checker.busy() > 0) return;
    const next = index.between(8 * 60, 90 * 60).find((l) => !done.has(l.address));
    if (!next) return;
    done.add(next.address);
    try { await checker.run(next.address, 'patrol'); last = { address: next.address, at: new Date().toISOString(), ok: true }; }
    catch (e) { last = { address: next.address, at: new Date().toISOString(), ok: false }; console.error('patrol:', e.message); }
    if (done.size > 20_000) done = new Set([...done].slice(-10_000));
    fs.writeFileSync(file, JSON.stringify([...done]));
  }
  setInterval(step, 45_000);
  setTimeout(step, 20_000);
  return { last: () => last, count: () => done.size };
}
