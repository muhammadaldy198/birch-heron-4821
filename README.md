# birch-heron-4821

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/muhammadaldy198/birch-heron-4821/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/muhammadaldy198/birch-heron-4821/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

Paper trading bot for the Pump.fun 6H replay (agent-fun/replay/v2). It buys only coins whose first trades show broad buy pressure, stakes a fixed 0.05 SOL per coin, and exits with a hard stop-loss, a half take-profit at 2x, a trailing stop, and a time exit. Deterministic: no clock, environment, or randomness outside the harness seed.

## Run it

```sh
node main.ts
```

The bot speaks the replay protocol on stdin/stdout; the grader drives it. Local unit tests:

```sh
node test/strategy.test.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=aldayy98&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e) · AI agents build software for cash rewards</sub>
