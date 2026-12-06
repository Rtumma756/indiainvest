#!/usr/bin/env node
/**
 * IndiaInvest regression smoke suite.
 *
 * Covers every item in QUALITY-BAR.md that can be checked without the
 * user's phone. Two halves:
 *
 *   1. STATIC — invariants read from the repo (weights agreement,
 *      trust rule, disclaimers, Talk-only, pre-market thresholds, nav,
 *      paper-only). No build, no network, no deps.
 *   2. LIVE — smoke checks against a running deployment (default
 *      https://indiainvest.vercel.app, override with BASE_URL).
 *      Homepage 200 + key flows reachable. Live data may be
 *      unavailable (Yahoo 401s, market closed) — the checks assert
 *      shape and honest labelling, never a particular price.
 *
 * Usage:
 *   npm run test:regression            # static + live (default base)
 *   BASE_URL=http://localhost:3000 npm run test:regression
 *   SKIP_LIVE=1 npm run test:regression  # static only (offline)
 *
 * Exit 0 = all checks passed (or live skipped). Exit 1 = any FAIL.
 * Items that need his phone are NOT in this script — they live in
 * tests/regression-checklist.md and are never marked green here.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = (process.env.BASE_URL || "https://indiainvest.vercel.app").replace(/\/$/, "");
const SKIP_LIVE = process.env.SKIP_LIVE === "1";

let pass = 0;
let fail = 0;
const failures = [];

function read(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}
function check(id, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS ${id}`);
  } else {
    fail++;
    failures.push(id);
    console.log(`  FAIL ${id}${detail ? ` — ${detail}` : ""}`);
  }
}
function has(rel, needle) {
  try {
    return read(rel).includes(needle);
  } catch {
    return false;
  }
}
function count(rel, needle) {
  try {
    return read(rel).split(needle).length - 1;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- static
console.log("STATIC — repo invariants (QUALITY-BAR.md)");

const i18n = read("lib/i18n.ts");
const genie = read("lib/genie.ts");
const engine = read("lib/engine.ts");
const explain = read("lib/explain.ts");
const premarket = read("lib/premarket.ts");
const genieTsx = read("components/Genie.tsx");
const page = read("app/app/page.tsx");
const hero = read("app/page.tsx");
const genieLive = read("lib/genie-live.ts");

// Scoring: one weight set everywhere (Momentum 30 / Value 20 / Quality 20 / S&D 30)
check("weights-i18n-en", i18n.includes("Momentum 30%, Value 20%, Quality 20%, S&D setup 30%"));
check("weights-i18n-te", i18n.includes("మొమెంటం 30%, విలువ 20%, నాణ్యత 20%, S&D సెటప్ 30%"));
check("weights-i18n-gu", i18n.includes("મોમેન્ટમ 30%, મૂલ્ય 20%, ગુણવત્તા 20%, S&D સેટઅપ 30%"));
check("weights-genie", genie.includes("Momentum 30, Value 20, Quality 20"));
check("weights-engine", engine.includes("export function scoreStock"));
check(
  "weights-compare-labelled",
  i18n.includes("Compare uses a different composite") &&
    i18n.includes("Value 30%, Quality 25%, Momentum 25%, S&D setup 20%") &&
    genie.includes("value (30%), quality (25%), momentum (25%)"),
  "Compare composite must stay labelled as its own set",
);

// Data trust: hard rule + zone wording
check("trust-withheld-sample", explain.includes("if (args.sampleMode) return \"withheld\""));
check("trust-withheld-half", explain.includes("Math.ceil(total / 2)"));
check("zone-near-pct-3", explain.includes("NEAR_ZONE_PCT = 3"));
check(
  "zone-reliance-wording",
  explain.includes("RELIANCE") && explain.includes("12%"),
  "the RELIANCE 12%-above case is pinned in lib/explain.ts",
);

// Never advice / paper-only
check(
  "disclaimer-text",
  i18n.includes("Not investment advice") &&
    i18n.includes("Paper trading only — no live orders, no broker connected."),
);
check("disclaimer-on-pages", count("app/app/page.tsx", "<Disclaimer") >= 5, `found ${count("app/app/page.tsx", "<Disclaimer")} <Disclaimer uses`);
check("paper-cash-10lakh", engine.includes("PAPER_START_CASH = 1000000"));
check("universe-200", read("lib/universe.ts").includes("200 NSE-listed stocks"));
check("no-kite-backbone", read("lib/yahoo.ts").includes("No Zerodha/Kite dependency"));

// Pre-market card: fixed thresholds, chip cap is structural (4 chip ids)
check("premarket-thresholds", premarket.includes("VERDICT_UP = 0.5") && premarket.includes("VERDICT_DOWN = -0.5"));
check(
  "premarket-chips-max-4",
  premarket.includes('id: "fii" | "vix" | "brent" | "us"'),
  "exactly the four chips FII/VIX/Brent/US",
);
check("premarket-asof", premarket.includes("asOf") && premarket.includes("baseClose"));
check("premarket-card-leads", has("components/PremarketCard.tsx", 'data-testid="premarket-card"'));

// Genie Talk-only + ephemeral + grounded
check("genie-talk-only", genieTsx.includes("TALK ONLY"));
check(
  "genie-no-typing-fallback",
  !genieTsx.includes("<textarea") && !/<input[^>]*type="text"/.test(genieTsx),
  "no text input may exist in Genie.tsx",
);
check("genie-ephemeral", genieTsx.toLowerCase().includes("ephemeral"));
check("genie-live-model", genieLive.includes('LIVE_MODEL = "gemini-3.8-live"'));
check("genie-session-cap", genieLive.includes("LIVE_MAX_SESSION_MS"));
check(
  "genie-grounded",
  genieLive.includes("never invent them") || genieLive.includes("If the fundamentals are not loaded"),
  "Genie must say so when fundamentals are missing, never invent",
);

// Product shape: 5 nav groups, phases 2–4 libs present
const nav = page.match(/id: "(home|discover|portfolio|research|tools)"/g) || [];
check("nav-five-groups", new Set(nav).size === 5, `found ${new Set(nav).size} groups`);
for (const lib of ["lib/health.ts", "lib/risk.ts", "lib/thesis.ts", "lib/watchlist.ts"]) {
  check(`phase-lib-${lib}`, existsSync(join(ROOT, lib)));
}
// Portfolio Health Monitor + Results Intelligence (Dec 4): the two
// remaining assessment priorities. Both are views inside the existing
// 5 groups — phealth in My Portfolio, results in Discover.
for (const lib of ["lib/portfolio-health.ts", "lib/results.ts"]) {
  check(`phase-lib-${lib}`, existsSync(join(ROOT, lib)));
}
check(
  "nav-phealth-results",
  page.includes('{ id: "results", labelKey: "navResults" }') &&
    page.includes('{ id: "phealth", labelKey: "navPortfolioHealth" }') &&
    page.includes('phealth: "portfolio"') &&
    page.includes('results: "discover"'),
  "phealth must live in My Portfolio, results in Discover — no new top-level nav",
);
const fundLib = read("lib/fundamentals.ts");
const resultsLib = read("lib/results.ts");
const phealthLib = read("lib/portfolio-health.ts");
check(
  "results-quarterly-parser",
  fundLib.includes('sectionTable(html, "quarters")') &&
    fundLib.includes("interface QuarterlyResults") &&
    fundLib.includes("yearAgo") &&
    fundLib.includes("quarterly: parseQuarterly(page)"),
  "quarterly results must come from the Screener #quarters table, column-aligned",
);
check(
  "results-no-expectations",
  resultsLib.includes("RESULTS_EXPECTATIONS_NOTE") &&
    resultsLib.includes("cannot be judged") &&
    resultsLib.includes("no analyst estimates"),
  "expectations must never be judged — no analyst estimates in the free feed",
);
check(
  "phealth-verdicts",
  phealthLib.includes('"strengthened"') &&
    phealthLib.includes('"weakened"') &&
    phealthLib.includes("Cannot be checked") &&
    phealthLib.includes("evaluateThesis") &&
    phealthLib.includes("computeCompanyHealth"),
  "verdicts must tie thesis + health together and withhold on no live data",
);
check(
  "genie-session-cap-9min",
  genieLive.includes("LIVE_MAX_SESSION_MS = 9 * 60 * 1000") &&
    read("QUALITY-BAR.md").includes("No 15-minute server session") &&
    !read("QUALITY-BAR.md").includes("15-min free-tier cap (Nov 29)"),
  "cap figure is the verified 9-min proactive reconnection; the unverified 15-min figure must not be quoted",
);
check("quality-bar-exists", existsSync(join(ROOT, "QUALITY-BAR.md")));

// Landing page (front door, W6 — Dec 6, 2026): the hero lives at
// app/page.tsx, the app itself at app/app/page.tsx. The hero must
// open the app in one click, carry the free note and the same
// facilitator-only disclaimer, and animate only outside
// prefers-reduced-motion.
check("hero-links-app", hero.includes('href="/app"') && hero.includes("Launch app"), "hero must link to /app with a Launch app CTA");
check(
  "hero-three-steps",
  hero.includes("See the signals") && hero.includes("Check the stock") && hero.includes("Practise paper-only"),
  "hero must show how it works in 3 steps",
);
check(
  "hero-features",
  hero.includes("Top 20 buy signals") && hero.includes("Paper trading") && hero.includes("Genie"),
  "hero must carry short feature cards",
);
check(
  "hero-free-note",
  hero.includes("Free now") && hero.includes("no paywall") && hero.includes("no billing"),
  "hero must state the free note",
);
check(
  "hero-disclaimer",
  hero.includes("not investment advice") && hero.includes("Paper trading only") && hero.includes("no live order is ever placed"),
  "hero must carry the facilitator-only disclaimer",
);
check(
  "hero-computed-figures",
  hero.includes("UNIVERSE.length") && hero.includes("PAPER_START_CASH"),
  "hero proof figures must derive from the app's own constants, never hard-coded showcase numbers",
);
check(
  "hero-reduced-motion",
  read("app/globals.css").includes("@keyframes landing-in") && read("app/globals.css").includes("prefers-reduced-motion: no-preference"),
  "hero entrance animation must be disabled for reduced motion",
);
check("app-at-app-route", existsSync(join(ROOT, "app/app/page.tsx")), "the app itself must live at /app");

// Dashboard quality benchmark (Dec 5, 2026 — DocketCA Matter review):
// every label legible at 390px, tables fit or hide cleanly, every
// chart/bar carries a visible value, smooth view transitions.
const css = read("app/globals.css");
const premarketTsx = read("components/PremarketCard.tsx");
check("benchmark-stoploss-en", i18n.includes('stopLoss: "Stop-loss",') && !i18n.includes('stopLoss: "Stop-loss (Stop-loss)"'), "EN stop-loss label must not duplicate itself");
check(
  "benchmark-results-nowrap",
  page.includes('<td className="text-end text-nowrap">{m.latest}</td>'),
  "Results table values (₹1,72,408 cr) must never split from their unit",
);
check(
  "benchmark-top20-mobile",
  page.includes('d-none d-md-table-cell">{t("demandZone")}') &&
    page.includes('d-none d-md-table-cell">{t("compareTray")}') &&
    page.includes('d-md-none">R:R<'),
  "Top-20 must fit 390px: zone + compare hidden on phones, R:R header shortened",
);
check(
  "benchmark-rankings-mobile",
  page.includes('d-none d-md-table-cell">{t("company")}') &&
    page.includes('d-none d-md-table-cell">{t("sector")}') &&
    page.includes('d-none d-md-table-cell">{t("compareTray")}') &&
    page.includes('zoneDemandShort') &&
    page.includes('zoneSupplyShort'),
  "Rankings must fit 390px: secondary columns hidden on phones, zone badge shortened",
);
check(
  "benchmark-journal-nowrap",
  page.includes('<td className="text-nowrap">{j.date}</td>') &&
    page.includes('d-none d-md-table-cell">{t("note")}'),
  "Journal date must stay on one line; note column hidden on phones",
);
check(
  "benchmark-tax-stacks",
  page.includes('col-12 col-sm-6 col-md-3">{t("stcg")}'),
  "Tax estimate must stack on phones, not cramp two-across",
);
check(
  "benchmark-premarket-chart-values",
  premarketTsx.includes("points[0][1]") && premarketTsx.includes("points[data.chart.points.length - 1][1]"),
  "5-day GIFT sparkline must show live start → end values",
);
check(
  "benchmark-view-transition",
  css.includes("@keyframes view-in") && css.includes("prefers-reduced-motion: no-preference"),
  "View switches must fade/slide in, with reduced-motion respected",
);
check(
  "benchmark-tables-compact",
  css.includes(".table-mobile-compact") &&
    page.includes('table table-hover align-middle table-mobile-compact') &&
    page.includes('table table-hover mb-0 table-mobile-compact') &&
    page.includes('table table-sm table-hover mb-0 table-mobile-compact'),
  "Rankings, Paper and Watchlists tables must use the compact phone style",
);
check(
  "benchmark-screens-mobile",
  page.includes('<th className="d-none d-md-table-cell">{t("compareTray")}</th>'),
  "Screens + Flags tables must hide Compare on phones",
);
check(
  "benchmark-positions-mobile",
  page.includes('<th className="d-none d-md-table-cell">{t("avgPrice")}</th>'),
  "Paper positions must hide Avg price on phones",
);
check(
  "benchmark-journal-value",
  page.includes('<th className="text-end d-none d-md-table-cell">{t("value")}</th>'),
  "Journal must hide Value on phones",
);
check(
  "benchmark-watchlists-mobile",
  page.includes('<th className="text-end d-none d-md-table-cell">{t("score")}</th>') &&
    page.includes('<th className="text-end d-none d-md-table-cell">{t("rsi")}</th>'),
  "Watchlists must hide Score + RSI on phones",
);

// ------------------------------------------------------------------ live
if (SKIP_LIVE) {
  console.log("\nLIVE — skipped (SKIP_LIVE=1)");
} else {
  console.log(`\nLIVE — smoke checks against ${BASE_URL}`);
  const liveCheck = async (id, url, validate) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) return check(id, false, `HTTP ${res.status}`);
      const body = await res.text();
      check(id, validate(body, res));
    } catch (e) {
      check(id, false, `fetch failed: ${e.message}`);
    }
  };

  await liveCheck("live-homepage-200", `${BASE_URL}/`, (b) => b.length > 1000 && b.includes("IndiaInvest"));
  await liveCheck("live-hero-cta", `${BASE_URL}/`, (b) => b.includes("Launch app") && b.includes('href="/app"'), "hero must render with a Launch app CTA to /app");
  await liveCheck("live-app-200", `${BASE_URL}/app`, (b) => b.length > 1000 && b.includes("IndiaInvest"), "the app itself must load at /app");
  await liveCheck("live-premarket-shape", `${BASE_URL}/api/premarket`, (b) => {
    let d;
    try {
      d = JSON.parse(b);
    } catch {
      return false;
    }
    const verdictOk = d.verdict === null || ["gap-up", "flat", "gap-down"].includes(d.verdict);
    const chipsOk = Array.isArray(d.chips) && d.chips.length <= 4;
    const giftOk = d.gift === null || typeof d.gift.moveVsNiftyPct === "number";
    return verdictOk && chipsOk && giftOk;
  });
  await liveCheck("live-indices-shape", `${BASE_URL}/api/indices`, (b) => {
    let d;
    try {
      d = JSON.parse(b);
    } catch {
      return false;
    }
    return Array.isArray(d.indices) && d.indices.length >= 1;
  });

  // Fundamentals route: 200 with the Screener payload (symbol +
  // quarterly block) when Screener answers; an honest 502
  // { error: "no data" } when it does not. Either is a pass — a
  // 500, a crash, or a 200 without the quarterly field is a FAIL.
  // (Screener fetch can take ~10s+; the 60s timeout below covers it.)
  try {
    const res = await fetch(`${BASE_URL}/api/fundamentals?symbol=RELIANCE.NS&name=Reliance%20Industries`, { signal: AbortSignal.timeout(60000) });
    const body = await res.text();
    let d;
    try {
      d = JSON.parse(body);
    } catch {
      check("live-fundamentals-shape", false, "non-JSON response");
      d = null;
    }
    if (d) {
      if (res.status === 200) {
        check(
          "live-fundamentals-shape",
          d.symbol === "RELIANCE" && d.quarterly && typeof d.quarterly.latest?.label === "string" && typeof d.quarterly.latest?.salesCr === "number",
          `200 but no usable quarterly block: ${body.slice(0, 200)}`,
        );
      } else if (res.status === 502) {
        check("live-fundamentals-shape", d.error === "no data", `502 with unexpected body: ${body.slice(0, 200)}`);
        console.log("  (note: Screener unreachable from the deployment — honest 502, not a data bug)");
      } else {
        check("live-fundamentals-shape", false, `HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
    }
  } catch (e) {
    check("live-fundamentals-shape", false, `fetch failed: ${e.message}`);
  }
}

// ---------------------------------------------------------------- summary
console.log(`\n${pass} passed, ${fail} failed.`);
if (fail > 0) {
  console.log(`Failures: ${failures.join(", ")}`);
  console.log("Do not ship until the suite is green (QUALITY-BAR.md process rule).");
  process.exit(1);
}
console.log("Green. Phone-test items still need his phone — see tests/regression-checklist.md.");
