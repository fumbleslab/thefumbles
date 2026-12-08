// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {FumbleVote} from "../src/FumbleVote.sol";

contract Deploy is Script {
    function run() external returns (FumbleVote fv) {
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        fv = new FumbleVote(vm.envOr("MIN_BALANCE", uint256(10_000e18)));
        require(fv.setter() == vm.addr(vm.envUint("DEPLOYER_KEY")), "setter must be the deployer");
        vm.stopBroadcast();
    }
}
