#!/usr/bin/env bash
# FumbleVote on Robinhood Chain mainnet (4663). The user runs the mainnet steps.
#   ./deploy.sh fork <archive-rpc>   rehearse on a local anvil fork: deploy, set a real Pons token, join + flip as a real holder
#   ./deploy.sh mainnet              deploy (key in ../.secrets/deployer.key), verify on Sourcify, print address + block
#   ./deploy.sh settoken 0xCA…       after launch: check the token on Pons, then set it (once, forever)
# The key is never printed.
set -euo pipefail
cd "$(dirname "$0")"
RPC=${RPC:-https://robinhood-rpc.publicnode.com}
CHAIN=4663
MIN=${MIN_BALANCE:-10000000000000000000000} # 10,000 tokens (18 decimals)

case "${1:-}" in
fork)
  FORK=${2:?archive rpc url}
  anvil --fork-url "$FORK" --port 8599 --silent >/dev/null 2>&1 &
  ANVIL=$!
  trap 'kill $ANVIL' EXIT
  until cast chain-id --rpc-url http://127.0.0.1:8599 >/dev/null 2>&1; do /bin/sleep 1; done
  L=http://127.0.0.1:8599
  export DEPLOYER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 # anvil test account 0
  forge script script/Deploy.s.sol --rpc-url $L --broadcast >/dev/null
  ADDR=$(jq -r '.receipts[0].contractAddress' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
  TOKEN=${FORK_TOKEN:-0xbef869ad1fe76057d2da044f20a83cac68683388}
  HOLDER=${FORK_HOLDER:-0x7e95a684a92c693ef9c3b0b019eda30fbabd3770}
  cast send "$ADDR" 'setToken(address)' "$TOKEN" --private-key $DEPLOYER_KEY --rpc-url $L >/dev/null
  cast rpc anvil_impersonateAccount "$HOLDER" --rpc-url $L >/dev/null
  cast send "$ADDR" 'join()' --from "$HOLDER" --unlocked --rpc-url $L >/dev/null
  cast send "$ADDR" 'flip()' --from "$HOLDER" --unlocked --rpc-url $L >/dev/null
  echo "fork ok: $ADDR snapshot=$(cast call "$ADDR" 'snapshot()(address,uint256,uint256,uint256,bool)' --rpc-url $L | tr '\n' ' ')"
  rm -rf broadcast/Deploy.s.sol/$CHAIN
  ;;
mainnet)
  DEPLOYER_KEY=$(cat ../.secrets/deployer.key)
  export DEPLOYER_KEY MIN_BALANCE=$MIN
  forge test >/dev/null
  forge script script/Deploy.s.sol --rpc-url "$RPC" --broadcast --slow 2>&1 | grep -viE "private|secret|key" | tail -4
  ADDR=$(jq -r '.receipts[0].contractAddress' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
  BLOCK=$(jq -r '.receipts[0].blockNumber' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
  echo "FumbleVote $ADDR  block $((BLOCK))"
  forge verify-contract "$ADDR" src/FumbleVote.sol:FumbleVote --chain $CHAIN --verifier sourcify --constructor-args "$(cast abi-encode 'c(uint256)' "$MIN")" --watch 2>&1 | tail -3 || true
  echo "Next: put {\"vote\":\"$ADDR\",\"voteBlock\":$((BLOCK))} in web/server/config.json"
  ;;
settoken)
  CA=${2:?token address}
  ADDR=$(jq -r '.receipts[0].contractAddress' broadcast/Deploy.s.sol/$CHAIN/run-latest.json)
  echo "Pons says: $(curl -s -A 'Mozilla/5.0' "https://ponsfamily.com/api/launches/$CA" | jq -r '(.item // .launch // .) | "\(.symbol) / \(.name)"')"
  echo "On chain: $(cast call "$CA" 'symbol()(string)' --rpc-url "$RPC") supply $(cast call "$CA" 'totalSupply()(uint256)' --rpc-url "$RPC")"
  read -r -p "Set $CA as the FumbleVote token forever? Type yes: " ok
  [ "$ok" = yes ] || { echo "Stopped."; exit 1; }
  cast send "$ADDR" 'setToken(address)' "$CA" --private-key "$(cat ../.secrets/deployer.key)" --rpc-url "$RPC" 2>&1 | grep -E "status|transactionHash"
  ;;
*) sed -n 2,6p "$0"; exit 1 ;;
esac
