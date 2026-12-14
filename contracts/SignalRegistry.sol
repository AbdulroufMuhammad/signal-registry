// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SignalRegistry
/// @notice Public, timestamped registry of trade signals (entry / stop / target).
///         A provider publishes a signal; anyone can later record how it ended, once.
///         Because publication time is fixed by the block, a signal can't be
///         back-dated or edited, so the track record is verifiable.
/// @dev Prices are unsigned integers in a fixed-point scale chosen by the provider
///      (e.g. 1e8). `market` is a free-form identifier such as bytes32("BTC/USD").
///      Outcomes can be recorded by anyone, so consumers should check `resolver`
///      (and ideally the price evidence off-chain) before trusting an outcome.
contract SignalRegistry {
    enum Side { Long, Short }
    enum Outcome { Pending, TargetHit, StopHit, Expired }

    struct Signal {
        address provider;
        uint64 publishedAt;
        uint64 expiresAt;      // 0 = no expiry
        Side side;
        Outcome outcome;
        uint64 resolvedAt;
        address resolver;
        bytes32 market;
        uint256 entry;
        uint256 stop;
        uint256 target;
    }

    struct Stats {
        uint32 published;
        uint32 targetHit;
        uint32 stopHit;
        uint32 expired;
    }

    Signal[] private _signals;
    mapping(address => Stats) private _stats;

    event SignalPublished(
        uint256 indexed id,
        address indexed provider,
        bytes32 indexed market,
        Side side,
        uint256 entry,
        uint256 stop,
        uint256 target,
        uint64 expiresAt,
        uint64 publishedAt
    );
    event OutcomeRecorded(uint256 indexed id, address indexed resolver, Outcome outcome, uint64 resolvedAt);

    error InvalidLevels();
    error InvalidExpiry();
    error UnknownSignal();
    error AlreadyResolved();
    error InvalidOutcome();
    error NotExpired();

    /// @notice Publish a new signal. Levels must be consistent with `side`:
    ///         Long: stop < entry < target. Short: target < entry < stop.
    /// @param expiresAt unix time after which the signal may be recorded as Expired; 0 for none.
    /// @return id the signal's index
    function publishSignal(
        bytes32 market,
        Side side,
        uint256 entry,
        uint256 stop,
        uint256 target,
        uint64 expiresAt
    ) external returns (uint256 id) {
        if (side == Side.Long) {
            if (!(stop > 0 && stop < entry && entry < target)) revert InvalidLevels();
        } else {
            if (!(target > 0 && target < entry && entry < stop)) revert InvalidLevels();
        }
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvalidExpiry();

        id = _signals.length;
        uint64 ts = uint64(block.timestamp);
        _signals.push(
            Signal({
                provider: msg.sender,
                publishedAt: ts,
                expiresAt: expiresAt,
                side: side,
                outcome: Outcome.Pending,
                resolvedAt: 0,
                resolver: address(0),
                market: market,
                entry: entry,
                stop: stop,
                target: target
            })
        );
        _stats[msg.sender].published++;
        emit SignalPublished(id, msg.sender, market, side, entry, stop, target, expiresAt, ts);
    }

    /// @notice Record the outcome of a signal. Callable by anyone, once per signal.
    ///         `Expired` is only allowed once the signal's expiry has passed.
    function recordOutcome(uint256 id, Outcome outcome) external {
        if (id >= _signals.length) revert UnknownSignal();
        if (outcome == Outcome.Pending) revert InvalidOutcome();
        Signal storage s = _signals[id];
        if (s.outcome != Outcome.Pending) revert AlreadyResolved();
        if (outcome == Outcome.Expired && (s.expiresAt == 0 || block.timestamp < s.expiresAt)) {
            revert NotExpired();
        }

        s.outcome = outcome;
        s.resolvedAt = uint64(block.timestamp);
        s.resolver = msg.sender;

        Stats storage st = _stats[s.provider];
        if (outcome == Outcome.TargetHit) st.targetHit++;
        else if (outcome == Outcome.StopHit) st.stopHit++;
        else st.expired++;

        emit OutcomeRecorded(id, msg.sender, outcome, s.resolvedAt);
    }

    /// @notice Total number of signals ever published.
    function signalCount() external view returns (uint256) {
        return _signals.length;
    }

    /// @notice Full record for a signal.
    function getSignal(uint256 id) external view returns (Signal memory) {
        if (id >= _signals.length) revert UnknownSignal();
        return _signals[id];
    }

    /// @notice Aggregate counts for a provider.
    function statsOf(address provider) external view returns (Stats memory) {
        return _stats[provider];
    }
}
