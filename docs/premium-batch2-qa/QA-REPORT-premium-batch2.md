# Premium Batch 2 — IndiaInvest / Auri QA (Dec 14, 2026)

Scope: presentation/journey only. Production untouched; Preview only.
Bar: `~/workspace/design-templates/references/premium-ui-*.jpg` +
TEMPLATES.md Dec 12 premium note, adapted to Auri content.

## Changes (2 files, +146/−1)
- `app/auri-shell.css`: ambient teal/gold/ice aurora wash, halo behind
  owl, staggered entrance rise, larger gradient-accent title, glass
  sticky landing header, deeper ask-bar/pill soft depth + hover lift,
  trust-strip styling, wider workspace canvas, glass workspace header
  depth, route fade, Bootstrap card/table/button/badge/alert/form
  premium radius + soft depth scoped under `.auri-workspace`
  (Bootstrap vars kept, dark theme preserved), reduced-motion off.
- `components/AuriShell.tsx`: title accent span + honest trust strip
  (Signals & research · Paper trading only · Never investment advice ·
  NSE & BSE — all existing product truths, no new claim).

## Diff audit (no-logic proof)
`git diff` vs base touches only the 2 files above + QA screenshots.
`components/Genie.tsx`, `lib/`, `app/app/page.tsx`: 0 lines changed.
Signals/paper/never-advice and Genie/Auri voice logic untouched.

## Verification
- `npx tsc --noEmit` green; `npm run build` green.
- Regression static 116/116; live vs Preview 125/125 (incl.
  live-auri-landing, live-auri-shell, deeplinks, premarket/indices/
  fundamentals shape). Auri intent 41/41.
- Headless Chromium screenshots 390/768/1440 landing + 390/1440
  workspace (Research pill): no horizontal overflow at any width,
  trust strip renders, workspace cards + disclaimer present,
  0 console errors. Screenshots in this folder (local prod build;
  headless Chrome cannot reach external URLs through the VM proxy,
  Preview itself verified by curl 200 + live regression).
- Production check: `indiainvest.vercel.app` serves no trust strip —
  production untouched.

## Honest limits
- Independent QA was a separate verification pass (diff audit +
  regression + screenshot probes), not a separate agent (depth cap).
- Voice/mic and real-Safari phone behaviour unproven until phone test.
- Workspace interiors inherit shell premium; dense data views were
  depth/radius-polished, not redesigned screen-by-screen.
