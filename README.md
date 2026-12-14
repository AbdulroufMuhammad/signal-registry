# SignalRegistry

A small on-chain registry for verifiable trade-signal track records.

- `publishSignal(market, side, entry, stop, target, expiresAt)` – publish a signal. The block timestamp is stored, so signals can't be back-dated or edited. Levels are validated (Long: `stop < entry < target`, Short: `target < entry < stop`).
- `recordOutcome(id, outcome)` – **anyone** can record how a signal ended (`TargetHit`, `StopHit`, or `Expired` after its expiry), once. The recorder and time are stored.
- `getSignal(id)`, `signalCount()`, `statsOf(provider)` – read the record and per-provider counts.

Prices are integers in a fixed-point scale of your choosing (e.g. 1e8); `market` is a `bytes32` label such as `"BTC/USD"`.

## Trust note
Outcomes are permissionless and first-write-wins, so the stored `resolver` matters: verify the recorder (and the price evidence) before relying on an outcome. This contract provides timestamped, tamper-proof commitments; it does not itself read price oracles.

## Develop
```
npm install
npx hardhat test
```
MIT licensed.
