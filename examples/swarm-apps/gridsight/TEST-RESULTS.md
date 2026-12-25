# GridSight — Test Results

Release-quality summary of the automated test suite for GridSight. This document is
the traceability record for the test-hardening and end-to-end epic (MF010 / E10).

## Date

2026-12-08

## Node Version

v26.0.0 (Node.js, macOS darwin 24.6.0)

## Total Tests

2209 tests across 216 suites in the full run
(`node --test "tests/**/*.test.*"`).

- Passed: 2208
- Failed: 0
- Skipped: 1
- Todo: 0

## Pass/Fail Breakdown

Full-suite command:

```sh
node --test "tests/**/*.test.*"
```

| Suite | Tests | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- |
| unit (`tests/unit/`) | 181 | 181 | 0 | 0 |
| integration (`tests/integration/`) | 31 | 31 | 0 | 0 |
| e2e (`tests/e2e/`) | 15 | 15 | 0 | 0 |
| other areas (see below) | 1982 | 1981 | 0 | 1 |
| **Total** | **2209** | **2208** | **0** | **1** |

Per-area detail for the "other areas" row (each measured with
`node --test "tests/<area>/**/*.test.*"`):

| Area | Tests | Area | Tests | Area | Tests |
| --- | --- | --- | --- | --- | --- |
| analyze | 75 | api | 89 | architecture | 12 |
| auth | 5 | charts | 323 | charts3d | 24 |
| comments | 9 | dashboard | 56 | db | 166 |
| e8 | 51 | formula | 147 | functions | 331 |
| grid | 106 | http | 12 | infrastructure | 16 |
| io | 60 | ml | 136 | model | 22 |
| offline | 5 | server | 6 | services | 12 |
| sheets | 22 | ui | 86 | utils | 6 |
| root-level `tests/*.test.mjs` | 205 | | | | |

## Skipped Tests

| Test | File | Reason |
| --- | --- | --- |
| `PWA serves the complete shell and last workbook offline, reloads, then recovers online` | `tests/e8-s7-pwa-e2e.test.mjs` | Playwright is not installed in this environment, so the browser-driven PWA case skips itself and the suite stays green on machines without a browser download. |

No other test is skipped, and no test is marked `todo`.

## Known Limitations

1. **No visual regression snapshots.** Chart tests assert computed geometry (pixel
   coordinates, angles, statistics, tick positions), not rendered pixels; there is no
   stored-image comparison suite.
2. **Canvas drawing is not asserted.** `ChartTile` is tested for binding, debounce
   and render-call behaviour; the pixels drawn by the 2D canvas context are not
   inspected.
3. **Coverage is measured per module, not per branch.** Only line coverage is gated;
   branch coverage for `public/charts/chart-tile.js` is below the line-coverage target.
4. **Time-scale labels are locale/timezone dependent.** `TimeScale._formatTick` uses
   local-time getters, so the exact label strings asserted in
   `tests/charts/scales.test.js` hold in the machine's local timezone (UTC in CI).
5. **The PWA browser test is skipped when Playwright is absent** (see
   *Skipped Tests* above), so offline/recovery behaviour is not exercised in this
   environment.
6. **One wall-clock performance assertion is flaky.** The case
   `Performance: TimeScale.map() ≤ 0.5µs per call (10000 calls < 5ms)` in
   `tests/charts/scales.test.js` measures elapsed time and can exceed its 5 ms
   budget on a loaded machine (observed once in 25 repeated runs of
   `tests/charts/**/*.test.*`). It is a timing-sensitive test owned by another card,
   so it was left unchanged here; it is not a functional regression.
7. **The repository-wide run includes suites owned by other cards** (API, E2E, ML,
   infrastructure); the chart coverage numbers quoted in `TESTING.md` come from the
   chart test files only.

### Owner sign-off

TODO_OWNER: written acknowledgment of the known limitations above is required from
the product owner. Record the PR comment or email link here once received, e.g.
`Owner sign-off: <https://github.com/<org>/<repo>/pull/<n>#issuecomment-...>` or
`Owner sign-off: <mailto:owner@example.com?subject=GridSight%20known%20limitations>`.
Until that link is present this section is **not** owner-approved.
