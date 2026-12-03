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
| Genie Talk-only, no typing fallback | `genie-talk-only`, `genie-no-typing-fallback` |
| Talk ephemeral | `genie-ephemeral` |
| Gemini Live model + session cap | `genie-live-model`, `genie-session-cap` |
| Genie grounded, never invents | `genie-grounded` |
| Nav is 5 groups, no screen lost | `nav-five-groups` |
| Phase 2–4 libs present (health, risk, thesis, watchlists) | `phase-lib-*` |
| QUALITY-BAR.md itself present | `quality-bar-exists` |

## Automated — live (scripts/regression-smoke.mjs)

| QUALITY-BAR item | Check id |
|---|---|
| Homepage loads | `live-homepage-200` |
| Pre-market API: verdict in {gap-up, flat, gap-down, null}, ≤4 chips, GIFT move numeric when present | `live-premarket-shape` |
| Indices API returns a list | `live-indices-shape` |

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

## Phone-test items — his phone only **[phone]**

| Item | Last result |
|---|---|
| Genie live voice quality as good as Muse / ChatGPT / Claude voice | Confirmed Nov 29, 2026: "It's good" (live voice). Re-check after any Genie/voice change. |
| Genie research voice (Phase 4 answers spoken back, grounded) | Pending — never tested. |
| Thesis wizard swipe | Pending — never tested. |
| Alerts firing for real (watchlist/monitoring) | Pending — never tested. |

## Known honest limits (not regressions — do not "fix" by hiding them)

- Yahoo v7 quote 401s: no P/E, dividend yield, market cap from that feed.
- EV/EBITDA, analyst ratings, PCR, FII/DII unavailable.
- Tata Motors out (Oct 2025 demerger, 49-name NIFTY 50 basket).
- First-load fundamentals take ~60s.
