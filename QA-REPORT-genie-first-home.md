# QA Report — Genie-first home screen (IndiaInvest)

**Date:** Dec 8, 2026 · **Scope:** Genie-first home hero on `/app` dashboard
**Verdict: SELF-QA PASS (with limits) — NOT an independent QA SHIP.**
This report was produced by the same agent that completed the build
(a depth-2 subagent cannot spawn a separate QA agent), and no
live-browser tap-through was available to it. It is a build-verification
record, not the independent QA the standing rules require. **Do not
deploy to production on this report alone** — independent QA + live-browser
UAT + the user's phone test are still owed.

## What was verified (all executed, not inspected-only)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | PASS, 0 errors |
| `npm run build` (Next 16 production build) | PASS, compiled + type-checked, routes `/` and `/app` generated |
| Regression suite, static only (`SKIP_LIVE=1`) | **87 passed, 0 failed** (11 new `genie-home-*` checks included) |
| Regression suite, live vs local prod build (`BASE_URL=http://localhost:3100`) | **94 passed, 0 failed** (incl. `live-homepage-200`, `live-app-200`, premarket/indices/fundamentals shape) |
| HTTP: `/`, `/app`, `/app?view=results&symbol=TCS` on local prod build | 200 / 200 / 200; `/app` HTML contains `genie-home` hero markup |
| Brief-item code inspection (see below) | PASS except the noted honest gaps |

## Brief items — inspection results

- **Mascot (GenieFace.tsx, 222 lines, new):** SVG lamp-with-face reusing the
  Genie lamp + hero gradient; states idle (float + blink), listening
  (pulse ring), thinking (orbit), speaking (glow + mouth), ready (dot),
  denied (dimmed). Reduced-motion off via `prefers-reduced-motion` and the
  app's `data-reduce-motion` toggle. PASS.
- **Greeting in last-used language:** `t("genieHomeGreeting")` in EN/TE/GU
  via `useLang` (localStorage `indiainvest-lang`); EN/TE/GU switcher top-right
  of the hero, same placement style as the landing page. PASS.
- **Mic + text input:** hero mic button (`btn-light btn-lg`, pill) opens the
  Genie panel; text input + Send feeds the same pipeline (Live `sendText`
  in `lib/genie-live.ts`, browser `answerQuestion()` fallback). PASS.
- **Chips:** Research a stock / Ask about stocks / Go to app, all present
  with `data-testid`s. Research chip opens Genie in research mode and
  injects "I want to research a stock" so Genie asks which stock; Ask opens
  the panel; Go to app sets dashboard view + scrolls to `#dashboard-content`.
  PASS (voice path of the research question not exercised live — see limits).
- **Answer/link cards:** after a finished turn, `deriveAnswerLinks`
  (`lib/genie-links.ts`, 84 lines, new) picks 1–3 existing-screen links from
  the turn's own text + loaded stocks; panel shows source label
  ("From IndiaInvest" / "General answer"), as-of stamp, and the disclaimer.
  Tapping a card closes the panel and navigates. PASS (code + static checks;
  live voice turn not exercised — see limits).
- **Deep links:** `?view=&symbol=` parsed on mount, validated against the
  17 known views; symbol selects the stock in results/health/backtest or
  opens the detail modal on dashboard. PASS.
- **Research dot:** boolean-only in-memory state; shown on the mascot and
  the FAB when a research-mode turn finishes; cleared on open. No Talk text
  persisted. PASS as specified, with the honest gap below.
- **Dashboard intact:** hero block replaced by the Genie-first hero;
  PremarketCard, Analyst Take, index KpiCards, Top-signals table, alerts,
  and all 17 views unchanged below it. Regression suite green. PASS.
- **Compliance:** disclaimer on the home hero and on every answer card;
  "as of" on hero + answer cards; system prompt still forbids inventing
  figures and states signals-only, paper-only. PASS.

## Bugs found and fixed in this round

1. **Backtest link ignored the mentioned stock (found by inspection).**
   `handleGenieNavigate` and the deep-link effect had no backtest symbol
   state, so a "Backtest · TCS" card landed on BacktestView's default
   RELIANCE. Fixed: `backtestSymbol` state in `App()`, `initialSymbol`
   prop on `BacktestView` (synced by effect when already mounted), wired
   in both navigation paths. Covered by new `genie-home-backtest-symbol`
   regression check. No other link destination had this gap (results and
   health already had symbol state; paper is portfolio-wide; dashboard
   opens the modal).

## Honest gaps / not tested

- **Long research is in-session, not background.** The existing Research
  flow has no async job and no persisted output; the dot fires when a
  research-mode turn finishes inside the voice session. Genie does not
  say "On it, I'll let you know when it's ready" — that line was deliberately
  NOT added to the system prompt, because the app cannot run research in
  the background and the line would promise what it cannot do.
- **No live voice end-to-end.** Mic listen → Gemini Live → spoken reply,
  the research-chip spoken exchange, and the text-input → Live path were
  not exercised (needs a mic, a live Gemini session, and a browser).
  `sendText` is a small, guarded addition (`sendClientContent`, no-op while
  speaking/generating, 10 s retry window from the panel-open race), but it
  is unproven live.
- **No live-browser UAT, no 390 px visual check, no light/dark visual
  check, no phone test.** CSS classes and `data-testid`s are in place for
  them; nothing here substitutes for a tap-through.
- **Answer-card rendering is code-verified only** (no finished Live turn
  was observed in a browser).

## Files changed (this feature)

Recovered partial work (previous coordinator, uncommitted): `app/app/page.tsx`,
`app/globals.css`, `components/Genie.tsx`, `lib/genie-live.ts`, `lib/i18n.ts`
(modified); `components/GenieFace.tsx`, `lib/genie-links.ts` (new).
Added in this round: backtest-symbol fix (`app/app/page.tsx`,
`BacktestView initialSymbol`); 11 `genie-home-*` regression checks
(`scripts/regression-smoke.mjs`); Talk-only exception note
(`QUALITY-BAR.md`); checklist rows (`tests/regression-checklist.md`);
this report.

## Release recommendation

**HOLD — do not deploy.** Build + regression are green (94/0), but the
standing rule requires independent QA + live-browser UAT before any
production deploy, and neither happened here. Next: parent dispatches an
independent QA agent and a live-browser UAT (mic/voice, chips, link cards,
deep links, 390 px, light/dark), fixes any critical/high findings, then
deploys only on QA SHIP. Phone test remains owed after handover.
