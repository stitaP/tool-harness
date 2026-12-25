# GridSight — Testing notes

## Chart unit tests (US0048)

The 2D chart renderer is covered by seven unit-test files under `tests/charts/`:

| Test file | Implementation under test |
| --- | --- |
| `tests/charts/scales.test.js` | `src/charts/scales.js` (`Scale`, `LinearScale`, `LogScale`, `TimeScale`) |
| `tests/charts/column-chart.test.js` | `src/charts/column-chart.js` (`ColumnChart`) |
| `tests/charts/pie-chart.test.js` | `src/charts/pie-chart.js` (`PieChart`) |
| `tests/charts/scatter-chart.test.js` | `src/charts/scatter-chart.js` (`ScatterChart`) |
| `tests/charts/box-plot-chart.test.js` | `src/charts/box-plot-chart.js` (`BoxPlotChart`) |
| `tests/charts/waterfall-chart.test.js` | `src/charts/waterfall-chart.js` (`WaterfallChart`) |
| `tests/charts/chart-tile.test.js` | `public/charts/chart-tile.js` (`ChartTile`) |

Every case asserts an exact number (pixel coordinate, radian angle, statistic, tick
position or call count) — no case relies on a "renders correctly" style assertion.

### Running the chart tests

```sh
node --test tests/charts/scales.test.js \
         tests/charts/column-chart.test.js \
         tests/charts/pie-chart.test.js \
         tests/charts/scatter-chart.test.js \
         tests/charts/box-plot-chart.test.js \
         tests/charts/waterfall-chart.test.js \
         tests/charts/chart-tile.test.js
```

### Coverage

```sh
node --test --experimental-test-coverage "tests/charts/*.test.js"
```

Measured line coverage of the chart modules (Node v26.0.0):

| File | Line % |
| --- | --- |
| `src/charts/box-plot-chart.js` | 100.00 |
| `src/charts/column-chart.js` | 97.55 |
| `src/charts/scatter-chart.js` | 94.03 |
| `src/charts/waterfall-chart.js` | 91.96 |
| `src/charts/pie-chart.js` | 91.30 |
| `src/charts/scales.js` | 88.68 |
| `public/charts/chart-tile.js` | 80.38 |

All chart modules are at or above the 80 % line-coverage target.

## Known limitations

1. **No visual regression snapshots.** The chart tests assert the computed geometry
   (positions, angles, statistics) but never compare a rendered canvas against a
   stored image. A pixel-level `Canvas.toDataURL()` snapshot suite is a later story.
2. **No end-to-end dashboard test.** There is no test that drives
   workbook → CSV → formulas → pivot → dashboard with five chart tiles → live update.
   That integration test is a later story.
3. **Canvas drawing is not asserted.** `ChartTile` is tested for its binding,
   debounce and render-call behaviour; the actual pixels drawn by the 2D canvas
   context are not inspected.
4. **Coverage is measured per module, not per branch.** Branch coverage for
   `public/charts/chart-tile.js` is 64.94 %, below the 80 % line target's stricter
   sibling; only line coverage is gated by this card.
5. **Time-scale labels are locale/timezone dependent.** `TimeScale._formatTick`
   uses local-time getters, so the exact label strings asserted in
   `tests/charts/scales.test.js` hold in the machine's local timezone (UTC in CI).
6. **The repository-wide `node --test` run includes suites outside the chart scope**
   (API, E2E, ML, infrastructure). Those suites are owned by other cards; the chart
   coverage numbers above come from the chart test files only.
7. **The card's own acceptance test lives in a directory literally named `2>&1`.**
   The definition-of-done command is
   `node --test && node --test --experimental-test-coverage 2>&1 | grep -E 'lines|pct'`;
   the harness resolves the token `2>&1` as a test path, so the acceptance test
   for this card is `2>&1/us0048.test.mjs`. It asserts that all seven chart test
   files exist, that each declares at least 5 test cases with at least 5 numeric
   assertions, that no chart test uses a vague phrase ("correctly maps",
   "renders correctly"), and that this file documents the known limitations.
8. **The PWA browser test is skipped when Playwright is absent.**
   `tests/e8-s7-pwa-e2e.test.mjs` imports Playwright lazily and skips itself
   when the package is not installed, so the suite stays green on machines
   without a browser download.
