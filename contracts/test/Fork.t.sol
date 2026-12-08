// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FumbleVote, IBalance} from "../src/FumbleVote.sol";

interface IERC20 {
    function transfer(address to, uint256 v) external returns (bool);
}

/// Runs against Robinhood Chain mainnet state with a real Pons token. Skipped without FORK_URL.
/// FORK_URL=<archive rpc> FORK_TOKEN=0x… FORK_HOLDER=0x… forge test --mc ForkTest
contract ForkTest is Test {
    FumbleVote fv;
    address token;
    address holder;
    uint256 constant MIN = 10_000e18;

    function setUp() public {
        string memory url = vm.envOr("FORK_URL", string(""));
        if (bytes(url).length == 0) return;
        vm.createSelectFork(url);
        token = vm.envAddress("FORK_TOKEN");
        holder = vm.envAddress("FORK_HOLDER");
        fv = new FumbleVote(MIN);
        fv.setToken(token);
    }

    modifier forked() {
        if (address(fv) == address(0)) vm.skip(true);
        _;
    }

    function test_fork_realHolderJoinsFlipsAndIsDroppedAfterSelling() public forked {
        assertEq(block.chainid, 4663);
        uint256 bal = IBalance(token).balanceOf(holder);
        assertGe(bal, MIN, "pick a wallet that holds");
        vm.startPrank(holder, holder);
        fv.join();
        fv.flip();
        vm.stopPrank();
        assertEq(fv.voters(), 1);
        assertEq(fv.fumbled(), 1);
        assertFalse(fv.groupRight());
        vm.expectRevert(FumbleVote.StillHolder.selector);
        fv.drop(holder);
        // the holder sends everything away: anyone may drop it now
        vm.prank(holder, holder);
        IERC20(token).transfer(address(0xBEEF), bal);
        fv.drop(holder);
        assertEq(fv.voters(), 0);
        assertEq(fv.fumbled(), 0);
    }

    function test_fork_strangerIsRefused() public forked {
        address stranger = makeAddr("stranger");
        vm.prank(stranger, stranger);
        vm.expectRevert(FumbleVote.NotHolder.selector);
        fv.join();
    }

    function test_fork_rejectsWalletAsToken() public forked {
        FumbleVote f = new FumbleVote(1);
        vm.expectRevert(FumbleVote.BadToken.selector);
        f.setToken(address(0xBEEF));
    }
}
