# The Fumbles

17 wobbly inspectors for any Pons token. Paste a token address: each Fumble tests one rule on public data (holders, launch, links, trading) and the majority decides. One Fumble can be wrong; the group is right far more often. It is a meme about error correction with a tool that works.

Live: https://thefumbles.xyz · Lab: https://thefumbles.xyz/app/ · Docs: https://thefumbles.xyz/docs/ · Bot: https://t.me/fumbleslabbot

## Fumble Check

- 17 rules in `web/src/rules.js`, shared by the server (to judge) and the site (to explain).
- A rule passes, flags, or abstains when it cannot read its data. With at least 9 votes cast, more passes than flags reads *steady*, otherwise *shaky*; with fewer it reads *can't tell*.
- Holder rules replay the token's Transfer events on Robinhood Chain from its launch block. Launch, link and trading rules read the public Pons API. Website rules fetch the page over https from public hosts only.
- A verdict is a first look, not a safety guarantee or advice.

## FumbleVote (the group answer)

`contracts/src/FumbleVote.sol` on Robinhood Chain mainnet (4663): `0x8f59697fbe3e92ac4262cbcfd683ba68299055d7`, source verified on Sourcify.

- Each holder wallet (10,000+ tokens) can `join()` and `flip()` its own bit. The contract keeps the counts; the group is right while fewer than half have fumbled.
- Anyone can `drop()` a wallet that sold below the minimum.
- Wallets only (`msg.sender == tx.origin`). The deployer can set the token address once and has no other power. No owner, no upgrade, holds no funds.
- Tests: `cd contracts && forge install foundry-rs/forge-std --no-git && forge test`.

## Layout

- `web/`: Vite site (landing, lab app, docs) and `web/server/`: one Node process (API, patrol, holder index, vote reader, Telegram bot).
  - `npm i && npm run build && node server/server.mjs`; settings in `server/config.json` (see `config.example.json`), `TG_TOKEN` and `RPC_URL` from the environment.
  - `npm test` runs the rule, math and bot tests.
- `contracts/`: FumbleVote, Foundry tests (unit, fuzz, mainnet fork) and `deploy.sh`.

## API

`/api/state` · `/api/holders` · `/api/market` · `/api/activity` · `/api/checks` · `/api/vote` · `/api/wallet?a=0x…` · `/api/check?ca=0x…`

## License

MIT
