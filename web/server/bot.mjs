// @fumbleslabbot: paste a Pons token address (or a ticker) in a chat, get the 17 votes back.
// Uses the same checker as the site, so a bot check and a web check give the same answer.
// Long polling only; no webhook, no stored messages. Channel posts are ignored.
import { VERDICTS } from '../src/rules.js';

const SITE = 'https://thefumbles.xyz';
const ADDR = /0x[0-9a-fA-F]{40}/;
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function formatCheck(v) {
  const t = v.token;
  const flags = v.checks.filter((c) => c.vote === 'no');
  const lines = [
    `<b>$${esc(t.symbol)}</b> · ${esc(t.name)}`,
    `<b>${VERDICTS[v.verdict].title}</b> ${v.yes} fine · ${v.no} flagged${v.abstain ? ` · ${v.abstain} sat out` : ''}`,
    VERDICTS[v.verdict].line,
  ];
  if (flags.length) lines.push('', '<b>Raised a hand:</b>', ...flags.map((c) => `• ${esc(c.found)}`));
  lines.push('', `<code>${t.address}</code>`, 'Public data only. Not financial advice.');
  return lines.join('\n');
}

const HELP = [
  '<b>The Fumbles</b>: 17 wobbly inspectors for any Pons token.',
  '',
  'Send a token address (0x…) or a ticker like <code>$QNTM</code>. Each Fumble tests one rule on public data: holders, launch, links, trading. The majority decides.',
  '',
  '/check 0x… or ticker: run a check',
  '/recent: the last checks',
  '/group: the on-chain group answer',
  '',
  `Full lab: ${SITE}/app/`,
].join('\n');

export function createBot({ token, checker, vote, ponsSearch }) {
  if (!token) return null;
  const api = async (method, body) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(method === 'getUpdates' ? 65_000 : 15_000) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw Object.assign(new Error(`telegram ${method}: ${j.description || r.status}`), { retry: j.parameters?.retry_after });
    return j.result;
  };
  const status = { username: null, startedAt: null, checks: 0, error: null };
  const lastAsk = new Map(); // chat id → time of last check, so one chat cannot flood the checker

  const send = (chat, text, extra = {}) => api('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
  const button = (ca) => ({ reply_markup: { inline_keyboard: [[{ text: 'Open the 17 Fumbles', url: `${SITE}/app/#/check?ca=${ca}` }]] } });

  async function resolve(q) {
    const a = q.match(ADDR);
    if (a) return { ca: a[0].toLowerCase() };
    const sym = q.replace(/^\$/, '').trim();
    if (!/^[A-Za-z0-9]{1,20}$/.test(sym)) return null;
    const items = (await ponsSearch(sym)).filter((l) => String(l.symbol).toLowerCase() === sym.toLowerCase());
    if (!items.length) return { none: sym };
    if (items.length === 1) return { ca: items[0].address.toLowerCase() };
    items.sort((x, y) => (y.marketCapUsd ?? 0) - (x.marketCapUsd ?? 0));
    return { many: sym, items: items.slice(0, 5) };
  }

  async function check(msg, q) {
    const chat = msg.chat.id;
    if (!q) return send(chat, 'Send a token address (0x…) or a ticker like <code>$QNTM</code>.');
    let r;
    try { r = await resolve(q); } catch { return send(chat, 'Pons did not answer. Try again in a minute.'); }
    if (!r) return send(chat, 'That is not a token address or a ticker.');
    if (r.none) return send(chat, `No Pons token with the ticker $${esc(r.none)}.`);
    if (r.many) return send(chat, [`${r.items.length} Pons tokens use $${esc(r.many)}. Send the address of the one you mean:`, '', ...r.items.map((l) => `• ${esc(l.name)}: <code>${l.address}</code>`)].join('\n'));
    const wait = 10_000 - (Date.now() - (lastAsk.get(chat) ?? 0));
    if (wait > 0) return send(chat, `One check at a time. Try again in ${Math.ceil(wait / 1000)} s.`);
    lastAsk.set(chat, Date.now());
    if (lastAsk.size > 5000) lastAsk.delete(lastAsk.keys().next().value);
    const note = await send(chat, '17 Fumbles are reading the chain…', { reply_to_message_id: msg.message_id, allow_sending_without_reply: true }).catch(() => null);
    let text, extra = {};
    try {
      const v = await checker.run(r.ca, 'telegram');
      status.checks++;
      text = formatCheck(v);
      extra = button(v.token.address);
    } catch (e) {
      text = e.status ? esc(e.message) : 'Pons or the chain did not answer. Try again.';
    }
    if (note) return api('editMessageText', { chat_id: chat, message_id: note.message_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }).catch(() => send(chat, text, extra));
    return send(chat, text, extra);
  }

  function recent(chat) {
    const rows = checker.recent().slice(0, 8);
    if (!rows.length) return send(chat, 'No checks yet.');
    return send(chat, ['<b>Last checks</b>', ...rows.map((c) => `• $${esc(c.symbol)}: ${VERDICTS[c.verdict].title} ${c.yes}/${c.yes + c.no}`), '', `More: ${SITE}/app/#/activity`].join('\n'));
  }

  function group(chat) {
    const s = vote?.summary();
    if (!s) return send(chat, 'The group answer contract is not connected.');
    if (!s.token) return send(chat, [`<b>Group answer</b> (FumbleVote)`, `<code>${s.address}</code>`, '', 'Voting opens when $FUMBLES is live and set in the contract.'].join('\n'));
    return send(chat, [`<b>Group answer</b> (FumbleVote)`, `${s.voters} holders voting, ${s.fumbled} fumbled.`, s.voters ? `The group is <b>${s.right ? 'right' : 'wrong'}</b>: ${s.right ? 'fewer than half' : 'half or more'} fumbled.` : 'Nobody has joined yet.', '', `${SITE}/app/#/vote`].join('\n'));
  }

  async function handle(u) {
    const msg = u.message;
    if (!msg?.text || msg.from?.is_bot) return; // channel posts, edits and joins are ignored
    const text = msg.text.trim();
    const isPrivate = msg.chat.type === 'private';
    const cmd = text.match(/^\/([a-z]+)(?:@(\w+))?\s*(.*)$/is);
    if (cmd) {
      if (cmd[2] && status.username && cmd[2].toLowerCase() !== status.username.toLowerCase()) return;
      const [, name, , arg] = cmd;
      switch (name.toLowerCase()) {
        case 'start': case 'help': return send(msg.chat.id, HELP);
        case 'check': return check(msg, arg.trim());
        case 'recent': return recent(msg.chat.id);
        case 'group': return group(msg.chat.id);
        default: return isPrivate ? send(msg.chat.id, HELP) : undefined;
      }
    }
    // in private chats a bare address or $TICKER is enough; in groups only an address
    if (ADDR.test(text)) return check(msg, text);
    if (isPrivate) return check(msg, text.split(/\s+/)[0]);
  }

  async function loop() {
    let offset = 0;
    for (;;) {
      try {
        const ups = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
        for (const u of ups) {
          offset = u.update_id + 1;
          handle(u).catch((e) => { status.error = e.message; console.error('bot:', e.message); });
        }
        status.error = null;
      } catch (e) {
        status.error = e.message;
        console.error('bot:', e.message);
        await sleep((e.retry ?? 5) * 1000);
      }
    }
  }

  return {
    async start() {
      try {
        const me = await api('getMe', {});
        status.username = me.username;
        await api('setMyCommands', { commands: [
          { command: 'check', description: 'Check a Pons token: address or ticker' },
          { command: 'recent', description: 'The last checks' },
          { command: 'group', description: 'The on-chain group answer' },
          { command: 'help', description: 'What the Fumbles do' },
        ] }).catch(() => {});
        status.startedAt = new Date().toISOString();
        console.log(`bot @${me.username} polling`);
        loop();
      } catch (e) {
        status.error = e.message;
        console.error('bot:', e.message);
        setTimeout(() => this.start(), 60_000).unref();
      }
    },
    status: () => ({ ...status }),
    handle, // for tests
  };
}
