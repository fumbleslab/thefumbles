// Holder index: replays the token's ERC-20 Transfer events from the launch block.
// A Fumble = a wallet with a balance above zero. Contracts (curve, pools, lockers) are left out;
// EIP-7702 delegated wallets (code 0xef0100…) still count as wallets.
import fs from 'node:fs';
import path from 'node:path';
import { parseAbiItem } from 'viem';

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const ZERO = '0x0000000000000000000000000000000000000000';
const DEAD = '0x000000000000000000000000000000000000dead';

export function createHolders({ pub, dataDir, token, startBlock }) {
  const file = path.join(dataDir, 'holders.json');
  let st = { token: null, lastBlock: null, balances: {}, first: {}, isContract: {} };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  if (st.token !== token) st = { token, lastBlock: null, balances: {}, first: {}, isContract: {} };
  let error = null, at = null, busy = false, caughtUp = false;
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(st)); fs.renameSync(`${file}.tmp`, file); };

  async function sync() {
    if (!token || busy) return;
    busy = true;
    try {
      const head = await pub.getBlockNumber();
      let from = st.lastBlock != null ? BigInt(st.lastBlock) + 1n : BigInt(startBlock);
      while (from <= head) {
        const to = from + 9999n < head ? from + 9999n : head;
        const logs = await pub.getLogs({ address: token, event: TRANSFER, fromBlock: from, toBlock: to });
        for (const l of logs) {
          const f = l.args.from.toLowerCase(), t = l.args.to.toLowerCase(), v = l.args.value;
          if (f !== ZERO) st.balances[f] = (BigInt(st.balances[f] ?? 0) - v).toString();
          st.balances[t] = (BigInt(st.balances[t] ?? 0) + v).toString();
          if (v > 0n && !(t in st.first)) st.first[t] = Number(l.blockNumber);
        }
        st.lastBlock = Number(to);
        from = to + 1n;
      }
      const unknown = Object.keys(st.balances).filter((a) => !(a in st.isContract) && BigInt(st.balances[a]) > 0n);
      for (let i = 0; i < Math.min(unknown.length, 400); i += 20) {
        await Promise.all(unknown.slice(i, i + 20).map(async (a) => {
          const code = await pub.getCode({ address: a }).catch(() => null);
          if (code === null) return;
          st.isContract[a] = !!code && code !== '0x' && !code.startsWith('0xef0100');
        }));
      }
      caughtUp = true; error = null; at = new Date().toISOString();
      save();
    } catch (e) { error = e.shortMessage || e.message; console.error('holders:', error); }
    finally { busy = false; }
  }

  /** wallets in the order they first received the token */
  function list() {
    return Object.entries(st.balances)
      .filter(([a, b]) => BigInt(b) > 0n && st.isContract[a] === false && a !== ZERO && a !== DEAD)
      .map(([a, b]) => ({ address: a, balance: b, block: st.first[a] ?? 0 }))
      .sort((x, y) => x.block - y.block || x.address.localeCompare(y.address));
  }

  const status = () => ({ updatedAt: at, lastBlock: st.lastBlock, indexing: !!token && !caughtUp, error: error ? 'Chain RPC is not answering. Showing the last good read.' : null });
  return { sync, list, status };
}
