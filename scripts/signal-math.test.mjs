#!/usr/bin/env node
/**
 * Signal-math guards (Dec 21, 2026 audit fix).
 *
 * The bug: entry = price, stop = demandLow·0.985, but the target was
 * manufactured as entry + risk·minRR, so the displayed R:R always read
 * back the chosen minimum — and when price had fallen below the demand
 * zone, the stop sat ABOVE the entry while risk was clamped to ₹0.01
 * and the setup still showed a clean 2.5:1.
 *
 * The fix under test: target is the near edge of the supply zone (an
 * actual level), rr = (target − entry)/(entry − stop) from those
 * levels, minRR is only a filter, and setups that are not ordered
 * stop < entry < target (or whose actual rr is below the minimum) are
 * excluded from signals / never the compare pick, with the reason
 * exposed on compare stats.
 *
 *   node scripts/signal-math.test.mjs
 *
 * lib/engine.ts imports "./universe" extensionlessly, which Node's
 * type-stripping cannot resolve, so the modules under test are first
 * compiled with the repo's own TypeScript into a temp dir.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "indiainvest-signal-math-"));
let engine;
let compare;
try {
  execFileSync(
    process.execPath,
    [
      join(ROOT, "node_modules/typescript/bin/tsc"),
      "lib/engine.ts", "lib/compare.ts",
      "--module", "commonjs", "--target", "es2022",
      "--moduleResolution", "node", "--esModuleInterop",
      "--skipLibCheck", "--outDir", outDir,
    ],
    { cwd: ROOT, stdio: "pipe" },
  );
  const require = createRequire(import.meta.url);
  engine = require(join(outDir, "engine.js"));
  compare = require(join(outDir, "compare.js"));
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

const { computeSignalLevels, todaysSignals, buildSampleStocks, backtestOnBars } = engine;
const { buildCompareStats, suggestPick } = compare;

let pass = 0;
let fail = 0;
function check(id, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS ${id}`);
  } else {
    fail++;
    console.log(`  FAIL ${id}${detail ? ` — ${detail}` : ""}`);
  }
}
const near = (a, b, eps = 0.005) => Math.abs(a - b) <= eps;

function stock(overrides = {}) {
  return {
    symbol: "TEST", yahoo: "TEST.NS", name: "Test Ltd", sector: "IT",
    group: "Midcap / Liquid", price: 100, prevClose: 99, changePct: 1,
    volume: 1000000, score: 80, momentum: 70, value: 70, quality: 70,
    sdSetup: 80, demandLow: 95, demandHigh: 102, supplyLow: 130,
    supplyHigh: 140, zone: "demand", rsi: 55, trend: "flat",
    sma20: 98, sma50: 96, sma200: 90, atr: 2, divYield: 0,
    marketCapCr: 10000, bars: 250, dataAsOf: "2026-12-21", sample: false,
    ...overrides,
  };
}

// ---------------------------------------------------------- actual levels
console.log("computeSignalLevels — target/rr from actual levels");
{
  const lv = computeSignalLevels(stock(), 2.5);
  check("valid-ordering", lv.valid && lv.stop < lv.entry && lv.entry < lv.target, JSON.stringify(lv));
  check("stop-below-demand", lv.stop === 93.58, `stop=${lv.stop}`); // 95 · 0.985
  check("target-is-supply-low", lv.target === 130, `target=${lv.target}`);
  check("target-not-derived-from-minrr", lv.target !== 116.05, "116.05 = entry + risk·2.5, the old manufactured target");
  check("rr-from-actual-levels", near(lv.rr, (130 - 100) / (100 - 93.58), 0.01) && lv.rr === 4.67, `rr=${lv.rr}`);
  check("rr-not-equal-minrr", lv.rr !== 2.5);

  // Changing the minimum must not move the target or the ratio — it is
  // a filter, not an input.
  const at2 = computeSignalLevels(stock(), 2);
  const at3 = computeSignalLevels(stock(), 3);
  check("minrr-does-not-move-levels",
    at2.target === at3.target && at2.rr === at3.rr && at2.valid && at3.valid,
    JSON.stringify({ at2, at3 }));
  const at5 = computeSignalLevels(stock(), 5);
  check("rr-below-minimum-invalid-but-honest",
    !at5.valid && at5.invalidReason === "rr-below-minimum" && at5.target === 130 && at5.rr === 4.67,
    JSON.stringify(at5));
}

// ------------------------------------------------- stop above entry (bug)
console.log("computeSignalLevels — broken demand zone / stop above entry");
{
  // Price fell through the demand zone: zone still reads "demand"
  // (price ≤ demandHigh) but demandLow·0.985 = 98.5 > entry 90.
  const broken = stock({ price: 90, demandLow: 100, demandHigh: 110 });
  const lv = computeSignalLevels(broken, 2.5);
  check("stop-above-entry-invalid", !lv.valid && lv.stop > lv.entry && lv.rr === 0, JSON.stringify(lv));
  check("stop-above-entry-reason", lv.invalidReason === "entry-below-demand-zone", lv.invalidReason);
  check("stop-above-entry-excluded-from-signals",
    todaysSignals([broken], [], 2.5).length === 0);

  // Just below the zone: stop (98.5) is under entry (99) but the zone
  // the stop is based on is already broken and risk is a sliver —
  // the old math showed rr = 2.5 on ₹0.50 of clamped risk.
  const sliver = stock({ price: 99, demandLow: 100, demandHigh: 110 });
  check("below-demand-sliver-risk-excluded",
    !computeSignalLevels(sliver, 2.5).valid && todaysSignals([sliver], [], 2.5).length === 0);
}

// ------------------------------------------------------- target ordering
console.log("computeSignalLevels — supply at/below entry");
{
  const inSupply = computeSignalLevels(stock({ supplyLow: 98, supplyHigh: 105 }), 2.5);
  check("target-below-entry-invalid",
    !inSupply.valid && inSupply.invalidReason === "target-not-above-entry" && inSupply.rr === 0,
    JSON.stringify(inSupply));
  const atEntry = computeSignalLevels(stock({ supplyLow: 100, supplyHigh: 105 }), 2.5);
  check("target-equal-entry-invalid", !atEntry.valid && atEntry.invalidReason === "target-not-above-entry");
  // Rounding: supply 100.004 displays as ₹100.00 = entry, so it is not
  // above the entry on the levels a user would see.
  const roundsToEntry = computeSignalLevels(stock({ supplyLow: 100.004, supplyHigh: 105 }), 2.5);
  check("target-rounding-to-entry-invalid", !roundsToEntry.valid, JSON.stringify(roundsToEntry));
}

// ------------------------------------------------------------ rr filter
console.log("computeSignalLevels — minimum R:R is a real filter");
{
  const weak = stock({ supplyLow: 110, supplyHigh: 115 }); // rr = 10/6.42 ≈ 1.56
  const lv = computeSignalLevels(weak, 2.5);
  check("weak-rr-invalid-at-2.5", !lv.valid && lv.invalidReason === "rr-below-minimum" && near(lv.rr, 1.56, 0.01), JSON.stringify(lv));
  check("weak-rr-excluded-at-2.5", todaysSignals([weak], [], 2.5).length === 0);
  const lowered = todaysSignals([weak], [], 1.5);
  check("weak-rr-included-at-1.5-with-actual-rr",
    lowered.length === 1 && near(lowered[0].rr, 1.56, 0.01) && lowered[0].target === 110,
    JSON.stringify(lowered[0] ?? null));

  // Exactly at the bar passes; just under it fails even though the
  // displayed ratio rounds up to the bar (16.03/6.42 ≈ 2.497 → 2.5).
  const exact = computeSignalLevels(stock({ supplyLow: 116.05, supplyHigh: 120 }), 2.5);
  check("rr-exactly-minimum-valid", exact.valid && exact.rr === 2.5, JSON.stringify(exact));
  const roundsUp = computeSignalLevels(stock({ supplyLow: 116.03, supplyHigh: 120 }), 2.5);
  check("rr-rounding-up-does-not-pass",
    !roundsUp.valid && roundsUp.invalidReason === "rr-below-minimum" && roundsUp.rr === 2.5,
    JSON.stringify(roundsUp));

  // A nonsense minimum falls back to the default bar instead of
  // disabling the filter.
  for (const bad of [0, -1, NaN, Infinity]) {
    const lvBad = computeSignalLevels(weak, bad);
    check(`minrr-${String(bad)}-falls-back-to-default`, !lvBad.valid && lvBad.invalidReason === "rr-below-minimum");
  }
}

// ------------------------------------------------------------- bad inputs
console.log("computeSignalLevels — non-finite / inverted zones");
{
  for (const [id, overrides] of [
    ["nan-price", { price: NaN }],
    ["zero-price", { price: 0 }],
    ["infinite-supply", { supplyLow: Infinity, supplyHigh: Infinity }],
    ["negative-demand", { demandLow: -5 }],
  ]) {
    const lv = computeSignalLevels(stock(overrides), 2.5);
    check(id, !lv.valid && lv.invalidReason === "non-finite-or-non-positive", JSON.stringify(lv));
  }
  const invertedDemand = computeSignalLevels(stock({ demandLow: 105, demandHigh: 95 }), 2.5);
  check("inverted-demand-zone", !invertedDemand.valid && invertedDemand.invalidReason === "inverted-zone");
  const invertedSupply = computeSignalLevels(stock({ supplyLow: 140, supplyHigh: 130 }), 2.5);
  check("inverted-supply-zone", !invertedSupply.valid && invertedSupply.invalidReason === "inverted-zone");
}

// --------------------------------------------------------- todaysSignals
console.log("todaysSignals — only ordered, above-bar setups, with actual rr");
{
  const valid = stock({ symbol: "VALID" });
  const broken = stock({ symbol: "BROKEN", price: 90, demandLow: 100, demandHigh: 110 });
  const weak = stock({ symbol: "WEAK", supplyLow: 110, supplyHigh: 115 });
  const inSupply = stock({ symbol: "SUPPLY", supplyLow: 98, supplyHigh: 105 });
  const signals = todaysSignals([broken, weak, inSupply, valid], [], 2.5);
  check("only-valid-signal-returned", signals.length === 1 && signals[0].symbol === "VALID",
    signals.map((s) => s.symbol).join(","));
  const s = signals[0];
  check("signal-ordering-and-rr",
    s.stop < s.entry && s.entry < s.target && s.rr >= 2.5 &&
    near(s.rr, (s.target - s.entry) / (s.entry - s.stop), 0.01),
    JSON.stringify(s));
  check("signal-carries-supply-zone", s.supplyLow === 130 && s.supplyHigh === 140 && s.target === s.supplyLow);
  check("signal-reason-names-supply-target", /supply zone/.test(s.reason) && s.reason.includes("4.67:1"), s.reason);

  // Invalid setups must not crowd valid ones out of the 40 cap: the
  // slice happens after the validity filter.
  const crowd = Array.from({ length: 45 }, (_, i) =>
    stock({ symbol: `BROKEN${i}`, price: 90, demandLow: 100, demandHigh: 110 }));
  const afterCrowd = todaysSignals([...crowd, valid], [], 2.5);
  check("valid-not-crowded-out-by-invalid",
    afterCrowd.length === 1 && afterCrowd[0].symbol === "VALID",
    afterCrowd.map((x) => x.symbol).join(","));

  // Invariant over the bundled sample universe (may legitimately be
  // empty — sample supply zones sit only ~4–7% above price, so their
  // actual rr rarely clears 2.5; that is the honest result).
  const sampleSignals = todaysSignals(buildSampleStocks(), [], 2.5);
  check("sample-signals-all-ordered-above-bar",
    sampleSignals.every((x) => x.stop < x.entry && x.entry < x.target && x.rr >= 2.5 &&
      near(x.rr, (x.target - x.entry) / (x.entry - x.stop), 0.01)),
    `${sampleSignals.length} sample signals`);
  console.log(`  (sample universe yields ${sampleSignals.length} signals at minRR 2.5)`);
}

// ---------------------------------------------------------------- compare
console.log("compare — levels validity exposed, pick never invalid");
{
  const good = buildCompareStats(stock({ symbol: "GOOD", trend: "up" }), [], [], "Mixed", 2.5);
  check("compare-valid-levels",
    good.levelsValid && good.levelsInvalidReason === null &&
    good.stop < good.entry && good.entry < good.target && good.target === 130 && good.rr === 4.67,
    JSON.stringify({ entry: good.entry, stop: good.stop, target: good.target, rr: good.rr }));

  // Highest composite + every confluence check, but price is below
  // the demand zone so the stop would sit above the entry.
  const brokenTop = buildCompareStats(
    stock({ symbol: "BROKEN", trend: "up", value: 100, quality: 100, momentum: 100, sdSetup: 100, price: 90, demandLow: 100, demandHigh: 110 }),
    [], [], "Mixed", 2.5,
  );
  check("compare-broken-levels-flagged",
    !brokenTop.levelsValid && brokenTop.levelsInvalidReason === "entry-below-demand-zone" &&
    brokenTop.stop > brokenTop.entry && brokenTop.rr === 0 && brokenTop.allConfluence,
    JSON.stringify({ stop: brokenTop.stop, entry: brokenTop.entry, rr: brokenTop.rr }));
  check("compare-pick-skips-invalid-top", suggestPick([brokenTop, good])?.stock.symbol === "GOOD");
  check("compare-no-pick-when-all-invalid", suggestPick([brokenTop]) === null);

  // Ordered levels whose actual rr is under the minimum are not a
  // pick either; lowering the minimum makes the same stock eligible
  // with its target/rr unchanged.
  const weakTop = buildCompareStats(
    stock({ symbol: "WEAK", trend: "up", value: 100, quality: 100, momentum: 100, sdSetup: 100, supplyLow: 110, supplyHigh: 115 }),
    [], [], "Mixed", 2.5,
  );
  check("compare-weak-rr-not-pick",
    !weakTop.levelsValid && weakTop.levelsInvalidReason === "rr-below-minimum" &&
    suggestPick([weakTop, good])?.stock.symbol === "GOOD",
    JSON.stringify({ rr: weakTop.rr, target: weakTop.target }));
  const weakLowered = buildCompareStats(weakTop.stock, [], [], "Mixed", 1.5);
  check("compare-weak-rr-pick-at-lower-minimum",
    weakLowered.levelsValid && weakLowered.target === weakTop.target && weakLowered.rr === weakTop.rr &&
    suggestPick([weakLowered, good])?.stock.symbol === "WEAK");
}

// --------------------------------------------------------------- backtest
console.log("backtestOnBars — nonsense minRR cannot put target ≤ entry");
{
  const bars = Array.from({ length: 160 }, (_, i) => {
    const close = 100 + i * 0.4 + Math.sin(i / 6) * 3;
    return {
      date: `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
      open: close, high: close + 1.5, low: close - 1.5, close, volume: 100000,
    };
  });
  const def = backtestOnBars("trend", "TEST", bars, 2.5);
  for (const bad of [0, -2, NaN]) {
    const r = backtestOnBars("trend", "TEST", bars, bad);
    check(`backtest-minrr-${String(bad)}-equals-default`,
      r.trades === def.trades && r.expectancyR === def.expectancyR && Number.isFinite(r.expectancyR),
      JSON.stringify(r));
  }
}

console.log(`\nsignal-math: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
