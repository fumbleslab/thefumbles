// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IBalance {
    function balanceOf(address account) external view returns (uint256);
}

/// @title FumbleVote: one holder wallet, one Fumble, one bit.
/// @notice A toy of quantum error correction on Robinhood Chain.
///         Every wallet that holds at least `minBalance` of the token may join and then flip its own bit.
///         One wallet, one vote: splitting tokens across wallets gives more votes, so read it as a toy, not a poll.
///         Bit 0 = steady (right). Bit 1 = fumbled (wrong).
///         The group answer is the majority bit: the group stays right while fewer than half fumble.
///         Anyone may drop a wallet that fell below `minBalance`, so the count stays honest.
///         Only wallets vote: calls through another contract are refused, so one transaction cannot add many voters.
/// @dev    The only privileged act is setting the token address once; after that nobody has any power.
///         No upgrade path, no funds: the contract rejects ETH and never moves tokens.
contract FumbleVote {
    enum Bit {
        None,
        Steady,
        Fumbled
    }

    /// @notice The address allowed to call setToken once. It has no other power.
    address public immutable setter;
    /// @notice Smallest balance (token units) that counts as holding. Fixed at deploy.
    uint256 public immutable minBalance;
    /// @notice The token whose holders may vote. Zero until set, then fixed forever.
    IBalance public token;

    /// @notice Wallets in the vote.
    uint256 public voters;
    /// @notice Wallets in the vote whose bit is 1.
    uint256 public fumbled;
    /// @notice Every join, flip and drop ever made.
    uint256 public moves;

    mapping(address => Bit) public bitOf;

    event TokenSet(address indexed token);
    event Joined(address indexed who, uint256 voters, uint256 fumbled);
    event Flipped(address indexed who, bool isFumbled, uint256 voters, uint256 fumbled);
    event Dropped(address indexed who, address indexed by, bool wasFumbled, uint256 voters, uint256 fumbled);

    error NotSetter();
    error TokenAlreadySet();
    error BadToken();
    error NoToken();
    error NotHolder();
    error StillHolder();
    error AlreadyIn();
    error NotIn();
    error WalletsOnly();

    constructor(uint256 minBalance_) {
        setter = msg.sender;
        minBalance = minBalance_ == 0 ? 1 : minBalance_;
    }

    /// @notice Fix the token address. Callable once, by the deployer only.
    function setToken(address t) external {
        if (msg.sender != setter) revert NotSetter();
        if (address(token) != address(0)) revert TokenAlreadySet();
        if (t.code.length == 0) revert BadToken();
        IBalance(t).balanceOf(address(this)); // reverts if t is not a token
        token = IBalance(t);
        emit TokenSet(t);
    }

    /// @notice Join the vote with bit 0 (steady). Needs at least `minBalance`.
    function join() external {
        _holder(msg.sender);
        if (bitOf[msg.sender] != Bit.None) revert AlreadyIn();
        bitOf[msg.sender] = Bit.Steady;
        unchecked {
            ++voters;
            ++moves;
        }
        emit Joined(msg.sender, voters, fumbled);
    }

    /// @notice Flip your own bit. Needs at least `minBalance` at the time of the flip.
    function flip() external {
        _holder(msg.sender);
        Bit b = bitOf[msg.sender];
        if (b == Bit.None) revert NotIn();
        if (b == Bit.Steady) {
            bitOf[msg.sender] = Bit.Fumbled;
            ++fumbled;
        } else {
            bitOf[msg.sender] = Bit.Steady;
            --fumbled;
        }
        unchecked {
            ++moves;
        }
        emit Flipped(msg.sender, b == Bit.Steady, voters, fumbled);
    }

    /// @notice Remove a wallet that holds less than `minBalance`. Anyone may call it.
    function drop(address who) external {
        Bit b = bitOf[who];
        if (b == Bit.None) revert NotIn();
        if (token.balanceOf(who) >= minBalance) revert StillHolder();
        delete bitOf[who];
        --voters;
        if (b == Bit.Fumbled) --fumbled;
        unchecked {
            ++moves;
        }
        emit Dropped(who, msg.sender, b == Bit.Fumbled, voters, fumbled);
    }

    /// @notice True while fewer than half of the voters fumble (and someone is voting).
    function groupRight() public view returns (bool) {
        return voters != 0 && fumbled * 2 < voters;
    }

    /// @notice Everything the site needs in one call.
    function snapshot()
        external
        view
        returns (address tokenAddress, uint256 voterCount, uint256 fumbledCount, uint256 moveCount, bool right)
    {
        return (address(token), voters, fumbled, moves, groupRight());
    }

    function _holder(address who) private view {
        if (who != tx.origin) revert WalletsOnly();
        if (address(token) == address(0)) revert NoToken();
        if (token.balanceOf(who) < minBalance) revert NotHolder();
    }
}
