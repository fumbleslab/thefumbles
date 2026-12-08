// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FumbleVote} from "../src/FumbleVote.sol";

contract MockToken {
    mapping(address => uint256) public balanceOf;

    function set(address a, uint256 v) external {
        balanceOf[a] = v;
    }
}

contract RevertingToken {
    bool public broken;

    function breakIt() external {
        broken = true;
    }

    function balanceOf(address) external view returns (uint256) {
        require(!broken, "nope");
        return 100;
    }
}

contract NoBalance {
    uint256 public x;
}

/// A contract that tries to vote on behalf of whoever calls it.
contract Relay {
    function join(FumbleVote fv) external {
        fv.join();
    }
}

contract FumbleVoteTest is Test {
    FumbleVote fv;
    MockToken tok;
    address a = address(0xA1);
    address b = address(0xB2);
    address c = address(0xC3);
    uint256 constant MIN = 10;

    event Joined(address indexed who, uint256 voters, uint256 fumbled);
    event Flipped(address indexed who, bool isFumbled, uint256 voters, uint256 fumbled);
    event Dropped(address indexed who, address indexed by, bool wasFumbled, uint256 voters, uint256 fumbled);

    function setUp() public {
        fv = new FumbleVote(MIN);
        tok = new MockToken();
        fv.setToken(address(tok));
        tok.set(a, MIN);
        tok.set(b, 5e18);
        tok.set(c, 70);
    }

    function _join(address w) internal {
        vm.prank(w, w);
        fv.join();
    }

    function _flip(address w) internal {
        vm.prank(w, w);
        fv.flip();
    }

    function test_setTokenOnceOnlyBySetter() public {
        FumbleVote f = new FumbleVote(1);
        assertEq(f.setter(), address(this));
        vm.prank(a);
        vm.expectRevert(FumbleVote.NotSetter.selector);
        f.setToken(address(tok));
        vm.expectRevert(FumbleVote.BadToken.selector);
        f.setToken(address(0xdead));
        vm.expectRevert(FumbleVote.BadToken.selector);
        f.setToken(address(0));
        address nb = address(new NoBalance());
        vm.expectRevert();
        f.setToken(nb);
        f.setToken(address(tok));
        assertEq(address(f.token()), address(tok));
        address other = address(new MockToken());
        vm.expectRevert(FumbleVote.TokenAlreadySet.selector);
        f.setToken(other);
    }

    function test_zeroMinBecomesOne() public {
        assertEq(new FumbleVote(0).minBalance(), 1);
    }

    function test_nothingWorksBeforeToken() public {
        FumbleVote f = new FumbleVote(1);
        vm.prank(a, a);
        vm.expectRevert(FumbleVote.NoToken.selector);
        f.join();
        vm.expectRevert(FumbleVote.NotIn.selector);
        f.drop(a);
    }

    function test_joinFlipAndGroupAnswer() public {
        _join(a);
        _join(b);
        _join(c);
        assertEq(fv.voters(), 3);
        assertTrue(fv.groupRight());
        _flip(a);
        assertEq(fv.fumbled(), 1);
        assertTrue(fv.groupRight(), "1 of 3 fumbled: group still right");
        _flip(b);
        assertFalse(fv.groupRight(), "2 of 3 fumbled: group wrong");
        _flip(b);
        assertEq(fv.fumbled(), 1);
        assertEq(uint8(fv.bitOf(b)), uint8(FumbleVote.Bit.Steady));
        assertEq(fv.moves(), 6);
    }

    function test_events() public {
        vm.expectEmit(true, false, false, true);
        emit Joined(a, 1, 0);
        _join(a);
        vm.expectEmit(true, false, false, true);
        emit Flipped(a, true, 1, 1);
        _flip(a);
        vm.expectEmit(true, false, false, true);
        emit Flipped(a, false, 1, 0);
        _flip(a);
        _flip(a);
        tok.set(a, MIN - 1);
        vm.expectEmit(true, true, false, true);
        emit Dropped(a, c, true, 0, 0);
        vm.prank(c);
        fv.drop(a);
    }

    function test_tieIsNotRight() public {
        _join(a);
        _join(b);
        _flip(a);
        assertFalse(fv.groupRight());
    }

    function test_emptyIsNotRight() public view {
        assertFalse(fv.groupRight());
    }

    function test_belowMinCannotJoinOrFlip() public {
        address d = address(0xD4);
        tok.set(d, MIN - 1);
        vm.prank(d, d);
        vm.expectRevert(FumbleVote.NotHolder.selector);
        fv.join();
        _join(a);
        tok.set(a, 0);
        vm.prank(a, a);
        vm.expectRevert(FumbleVote.NotHolder.selector);
        fv.flip();
    }

    function test_contractsCannotVote() public {
        Relay r = new Relay();
        tok.set(address(r), 1e18);
        vm.prank(a, a);
        vm.expectRevert(FumbleVote.WalletsOnly.selector);
        r.join(fv);
        // a contract calling for itself, with tx.origin someone else
        vm.prank(address(r), a);
        vm.expectRevert(FumbleVote.WalletsOnly.selector);
        fv.join();
        assertEq(fv.voters(), 0);
    }

    function test_noDoubleJoinNoFlipBeforeJoin() public {
        vm.prank(a, a);
        vm.expectRevert(FumbleVote.NotIn.selector);
        fv.flip();
        _join(a);
        vm.prank(a, a);
        vm.expectRevert(FumbleVote.AlreadyIn.selector);
        fv.join();
    }

    function test_dropOnlyBelowMin() public {
        _join(a);
        _join(b);
        _flip(a);
        vm.expectRevert(FumbleVote.StillHolder.selector);
        fv.drop(a);
        vm.expectRevert(FumbleVote.StillHolder.selector);
        fv.drop(b);
        tok.set(a, MIN - 1);
        vm.prank(c);
        fv.drop(a);
        assertEq(fv.voters(), 1);
        assertEq(fv.fumbled(), 0);
        assertEq(uint8(fv.bitOf(a)), 0);
        vm.expectRevert(FumbleVote.NotIn.selector);
        fv.drop(a);
        // comes back as steady after buying again
        tok.set(a, MIN);
        _join(a);
        assertEq(fv.voters(), 2);
        assertEq(uint8(fv.bitOf(a)), uint8(FumbleVote.Bit.Steady));
        assertEq(fv.fumbled(), 0);
    }

    function test_dropSteadyKeepsFumbledCount() public {
        _join(a);
        _join(b);
        _flip(b);
        tok.set(a, 0);
        fv.drop(a);
        assertEq(fv.voters(), 1);
        assertEq(fv.fumbled(), 1);
    }

    function test_revertingTokenChangesNothing() public {
        RevertingToken rt = new RevertingToken();
        FumbleVote f = new FumbleVote(1);
        f.setToken(address(rt));
        vm.prank(a, a);
        f.join();
        rt.breakIt();
        vm.prank(a, a);
        vm.expectRevert();
        f.flip();
        vm.expectRevert();
        f.drop(a);
        vm.prank(b, b);
        vm.expectRevert();
        f.join();
        assertEq(f.voters(), 1);
        assertEq(f.fumbled(), 0);
    }

    function test_takesNoFunds() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(fv).call{value: 1}("");
        assertFalse(ok);
    }

    function test_snapshot() public {
        _join(a);
        _flip(a);
        (address t, uint256 v, uint256 f, uint256 m, bool r) = fv.snapshot();
        assertEq(t, address(tok));
        assertEq(v, 1);
        assertEq(f, 1);
        assertEq(m, 2);
        assertFalse(r);
    }

    /// Random sequence of joins, flips and drops: counters always match the stored bits.
    function testFuzz_countersMatchBits(uint256 seed) public {
        address[6] memory ws = [address(0x11), address(0x12), address(0x13), address(0x14), address(0x15), address(0x16)];
        for (uint256 i = 0; i < 6; i++) tok.set(ws[i], MIN);
        for (uint256 step = 0; step < 60; step++) {
            uint256 r = uint256(keccak256(abi.encode(seed, step)));
            address w = ws[r % 6];
            uint256 act = (r >> 8) % 4;
            FumbleVote.Bit bit = fv.bitOf(w);
            bool holds = tok.balanceOf(w) >= MIN;
            if (act == 0 && bit == FumbleVote.Bit.None && holds) _join(w);
            else if (act == 1 && bit != FumbleVote.Bit.None && holds) _flip(w);
            else if (act == 2) tok.set(w, holds ? 0 : MIN);
            else if (act == 3 && bit != FumbleVote.Bit.None && !holds) fv.drop(w);
        }
        uint256 v;
        uint256 f;
        for (uint256 i = 0; i < 6; i++) {
            FumbleVote.Bit bit = fv.bitOf(ws[i]);
            if (bit != FumbleVote.Bit.None) v++;
            if (bit == FumbleVote.Bit.Fumbled) f++;
        }
        assertEq(fv.voters(), v);
        assertEq(fv.fumbled(), f);
        assertEq(fv.groupRight(), v != 0 && f * 2 < v);
    }
}
