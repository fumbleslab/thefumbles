import test from 'node:test';
import assert from 'node:assert/strict';
import { createBot, formatCheck } from '../server/bot.mjs';
import { judge } from '../src/rules.js';

const CA = '0x' + 'ab'.repeat(20);
const facts = { wallets: 120, top1: 9.5, top10: 25, creatorShare: 1, earlyShare: 4, gifted: 0, taxPct: 1, tickerTwins: 0, nameTwins: 0, creatorOthers: 0, description: 80, website: { ok: true, status: 200 }, x: 'https://x.com/abc', siteNames: true, minutesSinceTrade: 5, traders: 30, biggestTrader: 12 };
const result = { token: { address: CA, name: 'Test <Coin>', symbol: 'TST' }, ...judge(facts) };

function rig({ search = [] } = {}) {
  const sent = [];
  globalThis.fetch = async (url, o) => {
    const method = String(url).split('/').pop();
    const body = JSON.parse(o.body);
    sent.push({ method, body });
    return { json: async () => ({ ok: true, result: { message_id: sent.length } }) };
  };
  const runs = [];
  const bot = createBot({ token: 't', checker: { run: async (ca, src) => { runs.push([ca, src]); return result; }, recent: () => [] }, vote: null, ponsSearch: async () => search });
  return { bot, sent, runs };
}
const msg = (text, type = 'private', id = 1) => ({ update_id: 1, message: { message_id: 9, text, chat: { id, type }, from: { is_bot: false } } });

test('formatCheck names the flags and escapes html', () => {
  const t = formatCheck(result);
  assert.match(t, /Looks steady\./);
  assert.match(t, /16 fine · 1 flagged/);
  assert.match(t, /Biggest wallet holds 9\.5%/);
  assert.match(t, /Test &lt;Coin&gt;/);
});

test('an address in a private chat runs a check and edits the waiting note', async () => {
  const { bot, sent, runs } = rig();
  await bot.handle(msg(`check ${CA.toUpperCase().replace('0X', '0x')} pls`));
  assert.deepEqual(runs, [[CA, 'telegram']]);
  assert.equal(sent[0].method, 'sendMessage');
  assert.equal(sent[1].method, 'editMessageText');
  assert.match(sent[1].body.reply_markup.inline_keyboard[0][0].url, /#\/check\?ca=0xabab/);
});

test('a second check in the same chat within 10 s is refused', async () => {
  const { bot, sent, runs } = rig();
  await bot.handle(msg(CA));
  await bot.handle(msg(CA));
  assert.equal(runs.length, 1);
  assert.match(sent.at(-1).body.text, /One check at a time/);
});

test('a ticker with several tokens asks for the address', async () => {
  const { bot, sent, runs } = rig({ search: [{ symbol: 'TST', name: 'A', address: CA, marketCapUsd: 5 }, { symbol: 'tst', name: 'B', address: '0x' + 'cd'.repeat(20), marketCapUsd: 9 }, { symbol: 'TSTX', name: 'C', address: CA }] });
  await bot.handle(msg('$TST'));
  assert.equal(runs.length, 0);
  assert.match(sent[0].body.text, /2 Pons tokens use \$TST/);
  assert.ok(sent[0].body.text.indexOf('B:') < sent[0].body.text.indexOf('A:'));
});

test('groups ignore plain chatter but answer /check@bot', async () => {
  const { bot, sent, runs } = rig({ search: [{ symbol: 'TST', name: 'A', address: CA }] });
  await bot.handle(msg('gm everyone', 'supergroup', 5));
  assert.equal(sent.length, 0);
  await bot.handle(msg('/check@fumbleslabbot $TST', 'supergroup', 5));
  assert.deepEqual(runs, [[CA, 'telegram']]);
});
