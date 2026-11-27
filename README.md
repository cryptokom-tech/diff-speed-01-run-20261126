# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/cryptokom-tech/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/cryptokom-tech/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's makefun-diff 1.0.0, entered in the make.fun
bounty "Diff two texts faster, 27 November 2026": `solve.js` exports
`run(input)`, returning exactly makefun-diff's patch of `{ old, new }` for
every input, and `main.ts` is the harness driver that reads
`/input/cases.json` and writes `/output/answers.json`.

The edit script follows the same rule as the reference: common prefix, then
common suffix, then Myers's greedy furthest-reaching search preferring a
deletion on a tie. The speed comes from integer line ids assigned over text
spans (no per-line string allocation), typed-array Myers frontiers with a
flat trace, and patch output built from slices of the original texts.
JavaScript only, no dependencies.

## Run it

```sh
node main.ts
```
