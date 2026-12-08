import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, RULES } from '../src/rules.js';
import { fetchSite } from '../server/check.mjs';

const good = { wallets: 120, top1: 3, top10: 20, creatorShare: 1, earlyShare: 5, gifted: 0, taxPct: 2, tickerTwins: 0, nameTwins: 0, creatorOthers: 0, description: 90, website: { ok: true, status: 200 }, x: 'https://x.com/someone', siteNames: true, minutesSinceTrade: 3, traders: 40, biggestTrader: 9 };

test('there are exactly 17 rules with unique ids', () => {
  assert.equal(RULES.length, 17);
  assert.equal(new Set(RULES.map((r) => r.id)).size, 17);
});
test('all good facts: 17 yes, steady', () => {
  const r = judge(good);
  assert.deepEqual([r.yes, r.no, r.abstain, r.verdict], [17, 0, 0, 'steady']);
});
test('missing data abstains and never counts as yes', () => {
  const r = judge(Object.fromEntries(Object.keys(good).map((k) => [k, null])));
  assert.deepEqual([r.yes, r.no, r.abstain, r.verdict], [0, 0, 17, 'unsure']);
});
test('bad facts: shaky', () => {
  const r = judge({ ...good, wallets: 4, top1: 40, top10: 70, creatorShare: 30, earlyShare: 50, gifted: 3, taxPct: 9, tickerTwins: 5, nameTwins: 2, website: { missing: true }, x: 'https://x.com/i/communities/1' });
  assert.equal(r.verdict, 'shaky');
  assert.equal(r.checks.find((c) => c.id === 'xlink').vote, 'no');
});
test('website fetch refuses private and non-https targets', async () => {
  for (const u of ['http://example.com', 'https://127.0.0.1/', 'https://localhost/', 'https://10.0.0.5/', 'https://169.254.169.254/latest', 'https://192.168.1.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://example.com:8799/']) {
    await assert.rejects(fetchSite(u), undefined, u);
  }
});
