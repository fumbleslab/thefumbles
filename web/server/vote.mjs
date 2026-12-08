// FumbleVote on Robinhood Chain: every join, flip and drop, replayed from events and kept on disk.
import fs from 'node:fs';
import path from 'node:path';
import { parseAbi } from 'viem';

const ABI = parseAbi([
  'event Joined(address indexed who, uint256 voters, uint256 fumbled)',
  'event Flipped(address indexed who, bool isFumbled, uint256 voters, uint256 fumbled)',
  'event Dropped(address indexed who, address indexed by, bool wasFumbled, uint256 voters, uint256 fumbled)',
  'function snapshot() view returns (address tokenAddress, uint256 voterCount, uint256 fumbledCount, uint256 moveCount, bool right)',
]);
const SPAN = 20_000n;

export function createVote({ pub, address, startBlock, dataDir }) {
  if (!address) return null;
  address = address.toLowerCase();
  const file = path.join(dataDir, 'vote.json');
  let s = { address, last: Number(startBlock) - 1, bits: {}, events: [] };
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d.address === address) s = d; } catch {}
  let snap = null, error = null, at = null, busy = false;

  async function sync() {
    if (busy) return;
    busy = true;
    try {
      const head = await pub.getBlockNumber();
      let from = BigInt(s.last + 1);
      const fresh = [];
      while (from <= head) {
        const to = from + SPAN - 1n < head ? from + SPAN - 1n : head;
        const logs = await pub.getLogs({ address, events: ABI.slice(0, 3), fromBlock: from, toBlock: to });
        fresh.push(...logs);
        s.last = Number(to);
        from = to + 1n;
      }
      const times = new Map();
      for (const b of [...new Set(fresh.map((l) => l.blockNumber))].slice(-60)) times.set(b, Number((await pub.getBlock({ blockNumber: b })).timestamp));
      for (const l of fresh) {
        const who = l.args.who.toLowerCase();
        if (l.eventName === 'Joined') s.bits[who] = 0;
        else if (l.eventName === 'Flipped') s.bits[who] = l.args.isFumbled ? 1 : 0;
        else delete s.bits[who];
        s.events.unshift({
          kind: 'vote', action: l.eventName.toLowerCase(), who, by: l.args.by?.toLowerCase() ?? null,
          fumbledBit: l.eventName === 'Flipped' ? (l.args.isFumbled ? 1 : 0) : null,
          voters: Number(l.args.voters), fumbled: Number(l.args.fumbled),
          block: Number(l.blockNumber), ts: times.get(l.blockNumber) ?? null, tx: l.transactionHash,
        });
      }
      s.events = s.events.slice(0, 500);
      if (fresh.length) { fs.writeFileSync(`${file}.tmp`, JSON.stringify(s)); fs.renameSync(`${file}.tmp`, file); }
      const [token, voters, fumbled, moves, right] = await pub.readContract({ address, abi: ABI, functionName: 'snapshot' });
      snap = { token: token === '0x0000000000000000000000000000000000000000' ? null : token.toLowerCase(), voters: Number(voters), fumbled: Number(fumbled), moves: Number(moves), right };
      error = null; at = new Date().toISOString();
    } catch (e) { error = 'The vote contract did not answer. Showing the last good read.'; console.error('vote:', e.shortMessage || e.message); }
    finally { busy = false; }
  }

  return {
    sync,
    summary: () => (snap ? { address, ...snap, lastBlock: s.last, updatedAt: at, error } : { address, token: null, voters: 0, fumbled: 0, moves: 0, right: false, lastBlock: s.last, updatedAt: at, error }),
    bits: () => s.bits,
    events: () => s.events,
  };
}
