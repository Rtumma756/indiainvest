# IndiaInvest regression checklist

Every item in `QUALITY-BAR.md`, mapped to how it is checked. Run the
automated half after EACH fix or update:

```bash
npm run test:regression            # static invariants + live smoke check
BASE_URL=http://localhost:3000 npm run test:regression   # against local dev
SKIP_LIVE=1 npm run test:regression                      # static only, offline
```

**Gate: no fix or update ships unless the suite is green.** Phone-test
items (`[phone]`) are checked by him on his phone and recorded here —
never marked green from a deploy check alone.

## Automated — static (scripts/regression-smoke.mjs)

| QUALITY-BAR item | Check id |
|---|---|
| Weights agree everywhere (30/20/20/30, EN/TE/GU) | `weights-i18n-en/te/gu`, `weights-genie`, `weights-engine` |
| Compare composite stays labelled as its own set | `weights-compare-labelled` |
| Hard trust rule: sample mode or <100/200 withholds signals | `trust-withheld-sample`, `trust-withheld-half` |
| Zone wording by distance, NEAR_ZONE_PCT = 3, RELIANCE 12% case | `zone-near-pct-3`, `zone-reliance-wording` |
| Disclaimers on every page | `disclaimer-text`, `disclaimer-on-pages` |
| Paper-only, virtual ₹10,00,000 | `paper-cash-10lakh` |
| 200-stock universe, Indian stocks only | `universe-200` |
| No Kite/broker backbone | `no-kite-backbone` |
| Pre-market thresholds ±0.5% | `premarket-thresholds` |
| Pre-market max 4 chips, as-of + base on every value | `premarket-chips-max-4`, `premarket-asof` |
| Pre-market card leads dashboard | `premarket-card-leads` |
| Genie Talk-only in the panel, no typing fallback there | `genie-talk-only`, `genie-no-typing-fallback` |
| Genie-first home: mascot, mic + text input, 3 chips, greeting in last-used language, disclaimer | `genie-home-face`, `genie-home-chips`, `genie-home-mic-text`, `genie-home-i18n` |
| Genie-first home: deep links ?view=&symbol=, answer link cards with source label + as-of, research dot (boolean only) | `genie-home-deeplink`, `genie-home-answer-links`, `genie-home-ready-dot`, `genie-home-links-lib` |
| Genie-first home: backtest link lands on the mentioned stock | `genie-home-backtest-symbol` |
| Genie-first home: text feeds Live sendText; mascot respects reduced motion | `genie-home-text-live`, `genie-home-reduced-motion` |
| Genie-first home (Dec 8 fix): typed question shows at once as a pending user message; browser fallback is not mic-gated; failed Live falls through to the browser answer; no session in 10 s falls back too; fallback waits for the data load so stock answers use real figures; a named-but-missing stock waits longer, and a stock whose data never arrives is labelled unavailable, never answered generic | `genie-text-pending-shown`, `genie-text-no-mic-gate`, `genie-text-live-failed-fallback`, `genie-text-no-session-fallback`, `genie-text-waits-for-data`, `genie-text-stock-data-wait-extended`, `genie-text-stock-unavailable-labelled` |
| Genie-first home (Dec 8 fix): an ultimately undeliverable question shows a visible error + retry; a pending question survives a session restart; the delivery loop restarts on a session restart (mode toggle / research request) so the question is delivered, not just kept | `genie-text-error-retry`, `genie-text-pending-survives-restart`, `genie-text-loop-restarts-on-session-restart` |
| Genie-first home (Dec 8 fix): answer card carries a condensed 2–3-line summary; research chip routes through the same text pipeline | `genie-text-summary`, `genie-text-research-chip-same-path` |
| Genie-first home (Dec 8 fix): deep-link symbol validated + applied on mount, before first paint (layout effect); symbol views show loading, never substitute-stock data, while it arrives; resolution does not wait for the full load; backtest-symbol fix intact; backtest empty-list fallback shows the current symbol, never hardcoded RELIANCE | `genie-home-deeplink-before-paint`, `genie-home-deeplink-mount-symbol`, `genie-home-deeplink-no-substitute`, `genie-home-deeplink-resolves-early`, `genie-home-backtest-symbol-intact`, `genie-home-backtest-fallback-symbol` |
| Talk ephemeral | `genie-ephemeral` |
| Gemini Live model + session cap | `genie-live-model`, `genie-session-cap` |
| Genie grounded, never invents | `genie-grounded` |
| Nav is 5 groups, no screen lost | `nav-five-groups` |
| Phase 2–4 libs present (health, risk, thesis, watchlists) | `phase-lib-*` |
| Portfolio Health + Results libs present | `phase-lib-portfolio-health`, `phase-lib-results` |
| New views homed in their groups (phealth in My Portfolio, results in Discover) | `nav-phealth-results` |
| Quarterly parser reads the Screener `#quarters` table, column-aligned | `results-quarterly-parser` |
| Results never judges expectations (no analyst estimates in the feed) | `results-no-expectations` |
| Portfolio Health verdicts exist and withhold on no live data | `phealth-verdicts` |
| Genie session cap is the 9-min proactive reconnection (no 15-min figure in code) | `genie-session-cap-9min` |
| QUALITY-BAR.md itself present | `quality-bar-exists` |
| Benchmark: EN stop-loss label not duplicated | `benchmark-stoploss-en` |
| Benchmark: Results values never split from their unit | `benchmark-results-nowrap` |
| Benchmark: Top-20 fits 390px (zone + compare hidden on phones, R:R short) | `benchmark-top20-mobile` |
| Benchmark: Rankings fits 390px (secondary columns hidden, zone badge short) | `benchmark-rankings-mobile` |
| Benchmark: Journal date on one line, note hidden on phones | `benchmark-journal-nowrap` |
| Benchmark: Tax estimate stacks on phones | `benchmark-tax-stacks` |
| Benchmark: 5-day GIFT sparkline shows live start → end values | `benchmark-premarket-chart-values` |
| Benchmark: View switches fade/slide in, reduced-motion respected | `benchmark-view-transition` |
| Benchmark: Rankings/Paper/Watchlists use compact phone table style | `benchmark-tables-compact` |
| Benchmark: Screens + Flags hide Compare on phones | `benchmark-screens-mobile` |
| Benchmark: Paper positions hide Avg price on phones | `benchmark-positions-mobile` |
| Benchmark: Journal hides Value on phones | `benchmark-journal-value` |
| Benchmark: Watchlists hide Score + RSI on phones | `benchmark-watchlists-mobile` |

## Design-system pilot (Dec 6, 2026 — proposal §6.3)

Automated in `scripts/regression-smoke.mjs` (static unless noted):

| Pilot item | Check id |
|---|---|
| Every token has a dark value | `ds-tokens-both-themes` |
| Accent stays IndiaInvest green `#1a6b3c` (light) / `#4ade80` (dark) | `ds-tokens-accent` |
| Canonical source exists (tokens.json, registry.json, CHANGELOG) | `ds-tokens-canonical` |
| App working copy matches the canonical registry byte for byte | `ds-app-copy-sync` |
| No paid deps; no @tremor/react, no Recharts/Motion runtime | `ds-no-paid-deps` |
| Tailwind v4 utilities only, `tw:` prefix, no preflight | `ds-tailwind-prefix` |
| Reduced-motion path: media query + manual setting + low-end detection | `ds-reduced-motion` |
| Top-bar Reduce motion toggle | `ds-reduce-motion-toggle` |
| Disclaimers on all three pilot screens | `ds-disclaimers-three-screens` |
| New strings exist in EN (TE/GU fall back — content gap, not invented) | `ds-i18n-new-keys-en`, `ds-i18n-fallback` |
| Figures unchanged — same lib engines, same formatters | `ds-figures-unchanged`, `ds-money-formatters` |
| KPI count-up via KpiCard + rAF NumberTicker | `ds-kpi-countup` |
| QoQ net-profit bridge on Results | `ds-bridge-present` |
| Sector concentration animated fill bars | `ds-concentration-fill` |
| Skeleton loading preserves layout | `ds-skeletons` |
| Reduce-motion toggle renders in the live app shell | `live-ds-shell` (live) |

Known pilot gaps (open, not regressions — see the pilot handover):
- TE/GU translations missing for the two new strings (`reduceMotion`,
  `resultsBridge`) — EN fallback renders meanwhile.
- Tremor source was NOT copied in (upstream fetch failed + Recharts-bound);
  the registry implements Tremor's visual language as hand-rolled SVG.
- Recharts and Motion runtimes deliberately not installed (§5.3 fallback);
  added JS is +11.9 kB gzip vs the pre-pilot baseline (budget 150 kB).
- Phone proof still owed: 390px tap-through of all three pilot screens,
  count-up/bridge/ring motion on his phone, dark-theme check on his phone.

## Automated — live (scripts/regression-smoke.mjs)

| QUALITY-BAR item | Check id |
|---|---|
| Homepage loads | `live-homepage-200` |
| Pre-market API: verdict in {gap-up, flat, gap-down, null}, ≤4 chips, GIFT move numeric when present | `live-premarket-shape` |
| Indices API returns a list | `live-indices-shape` |
| Fundamentals API: RELIANCE returns Screener data with a quarterly block (or an honest 502 when Screener is unreachable) | `live-fundamentals-shape` |

Live data may be unavailable (Yahoo 401s, market closed) — these checks
assert shape and honest labelling, never a particular price. A live
failure is still a FAIL: investigate before shipping, don't wave it
through. If the deployment itself is unreachable from this machine,
record that as the reason instead of marking green.

## Manual — live site, no phone needed

After each fix, spot-check on the live site (https://indiainvest.vercel.app):

- [ ] Dashboard: pre-market card is first; verdict + reason + chips visible; every value shows an as-of time or date.
- [ ] Signals: cards hidden with a clear label when data is sample/thin; shown with data stamps when loaded.
- [ ] A stock detail: plain-English explanation present; zone wording reads "in" / "just above by X%" / "X% above" — never "near" for a far price.
- [ ] Learn → "How scores work": four weights 30/20/20/30, plus the Compare composite note.
- [ ] Compare: footer reads "Compare composite weights:".
- [ ] Paper trading: virtual ₹10,00,000; GTT trigger and basket buy reachable; tax note says informational only.
- [ ] Language toggle EN/TE/GU switches the UI chrome.
- [ ] Backtest page labels results hypothetical and shows the walk-forward note.
- [ ] My Portfolio → Portfolio Health: empty paper portfolio shows the empty state pointing at Paper Trading (no fake summary); with a holding, the verdict, "what changed" lines and sector table match the paper buy price/date.
- [ ] Discover → Results Intelligence: RELIANCE shows the latest quarter with QoQ/YoY figures and the "expectations cannot be judged" note; a stock with no quarterly table says so plainly instead of a summary.
- [ ] Genie home text (Dec 8 fix): type "What is the score for TCS?" → the question shows at once as pending, then the answer card renders with "From IndiaInvest", a 2–3-line summary and TCS link cards; tapping "Results · TCS" lands on Results with TCS selected.
- [ ] Genie research chip: tapping "Research a stock" shows the question pending, then the research answer card; no silent drop.
- [ ] Deep links: `/app?view=results&symbol=TCS` and `/app?view=backtest&symbol=TCS` show TCS from the first data render — never RELIANCE first, even while the load is still running.

## Phone-test items — his phone only **[phone]**

| Item | Last result |
|---|---|
| Genie live voice quality as good as Muse / ChatGPT / Claude voice | Confirmed Nov 29, 2026: "It's good" (live voice). Re-check after any Genie/voice change. |
| Genie home text on his phone: typed question → pending → answer card with source + summary + link cards (Live voice end-to-end still needs his phone; headless-browser verification passed Dec 8, 2026 on the browser-fallback path) | Pending — never tested. |
| Genie research voice (Phase 4 answers spoken back, grounded) | Pending — never tested. |
| Thesis wizard swipe | Pending — never tested. |
| Alerts firing for real (watchlist/monitoring) | Pending — never tested. |
| Portfolio Health Monitor on a real paper holding (verdict + "what changed" lines) | Pending — never tested. |
| Results Intelligence on a known stock (latest quarter, QoQ/YoY figures) | Pending — never tested. |

## Known honest limits (not regressions — do not "fix" by hiding them)

- Yahoo v7 quote 401s: no P/E, dividend yield, market cap from that feed.
- EV/EBITDA, analyst ratings, PCR, FII/DII unavailable.
- Tata Motors out (Oct 2025 demerger, 49-name NIFTY 50 basket).
- First-load fundamentals take ~60s.
