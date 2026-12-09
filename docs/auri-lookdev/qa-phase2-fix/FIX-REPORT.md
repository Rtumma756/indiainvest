# AURI Phase 2 — Live-Preview Failure: Diagnosis + Fix Report

**Date:** Dec 9, 2026, ~1:30 a.m. EST. **Branch:** `auri-production`.
**Broken Preview:** dpl_6MzVZM6VmzwVVf4FXkAR6LZocTDD @ 2abb922 —
https://indiainvest-kk3gr3a26-rtumma756.vercel.app (unchanged by this fix round
until the redeploy below lands).

## Symptom (live-browser UAT, Dec 9, 00:43–00:45 EST)

No `<canvas>` in the DOM at all. What renders is a small (~110 px) flat 2D
AURI image, static and expressionless, identical in light/dark/thinking/
after-answer states. Genie text Q&A works; greeting, layout, sidebar all
present.

## Root cause

**The low-end device heuristics in reduced-motion auto-detection.**
`app/layout.tsx` (inline script, runs before hydration) and
`components/design-system/use-reduced-motion.ts` (`getReducedMotion()` /
`isLowEndDevice()`) treated the browser as "low-end" and set
`data-reduce-motion="true"` whenever `navigator.hardwareConcurrency <= 4`
OR `navigator.deviceMemory <= 4` OR Save-Data was on — with no user
preference set and no OS reduced-motion setting. `AuriCharacter` reads that
attribute once at mount (`readReducedMotion()`) and returns the SVG tier
directly; the canvas never mounts, the GLB is never even fetched.

This is a pre-Phase-2 design decision (design-system proposal §5.3), not a
Phase 2 regression — but Phase 2 made it the headline failure: the whole
point of Phase 2 is the rigged 3D character, and the gate silently replaced
it with the static fallback on any 4-core machine, cloud browser, or most
phones. Phase 1's live UAT "passed" in the same browser because the SVG
fallback draws the same figure at 160 px and is visually near-identical
there — the UAT could not tell canvas from fallback by eye.

## Evidence (all local, production build served on :3123)

- **Round 1** (`probe-local-signatures.json`, script
  `~/workspace/.qa-work/probe-local-auri.mjs`): baseline with default
  settings reproduces the UAT symptom exactly — `canvas: null`,
  `svgCount: 1`, `reduceMotionAttr: "true"`, `matchMediaReduce: false`,
  `lsMotion: null`, **zero `/auri/*` requests**. The gate fired on hardware
  heuristics alone (this machine: 4 cores). All four variants (baseline,
  glb-blocked, draco-blocked, reduced-motion) look identical — the gate
  short-circuits before any GLB fetch. A React #418 hydration error also
  appears whenever the gate fires (server prerenders the canvas path,
  client swaps to SVG).
- **Round 2** (`probe-local-signatures2.json`, motion forced OFF via
  `localStorage 'off'`): baseline mounts the canvas (300 px buffer at
  21 s). **GLB-blocked and Draco-blocked variants KEEP the canvas in the
  DOM** (empty, SVG cover on top) and log loud errors
  (`Could not load /auri/auri.glb: Failed to fetch`,
  `TypeError: Failed to fetch` ×4). A fetch failure therefore CANNOT
  produce the UAT symptom (no canvas at all) — GLB/Draco failure is ruled
  out as the cause.
- **Why Phase 2 QA missed it:** QA's probe (`probe2.mjs`) sets
  `localStorage 'indiainvest-reduce-motion' = 'off'` AND forces
  `hardwareConcurrency = 8` in its init script — both defeat the gate.
  The gate never fired in QA's environment.
- **Live-Preview probe was blocked:** VM egress is down (direct curl 000;
  CONNECT via the credentialed egress proxy times out; the egress relay on
  :18080 died and was replaced by a local relay on :18082, which also
  times out upstream). The first live probe (`probe-preview-app.json`)
  died at TLS with `ERR_SSL_PROTOCOL_ERROR` — an egress failure, not a
  site failure. The deployment itself was verified READY/ref/SHA by the
  main agent via the Vercel API, and the GLB + Draco files are tracked in
  git at 2abb922 (`git ls-files public/draco public/auri`), so the files
  are in the deployment. The live Preview still needs a direct probe once
  egress recovers — see "Still owed".

## Fix (this branch)

1. **Removed the hardware heuristics from reduced-motion auto-detection**
   (both places, in lockstep, or hydration disagrees):
   - `app/layout.tsx` inline script: reduced-motion is now `localStorage
     'on'` OR (`localStorage` not `'off'` AND `prefers-reduced-motion:
     reduce`). No core/memory/Save-Data test.
   - `components/design-system/use-reduced-motion.ts`: `getReducedMotion()`
     now consults only the manual setting and the OS media query.
     `isLowEndDevice()` is kept (exported by the design-system index) but
     marked deprecated and no longer consulted; do not reintroduce it as a
     reduced-motion source without a user-facing override that defaults the
     character ON.
   - The canonical registry copy
     (`~/workspace/design-system/registry/use-reduced-motion.ts`) was
     updated byte-identically (the `ds-app-copy-sync` regression check
     requires it). The design-system repo change is a separate commit
     there; its pre-existing `CHANGELOG.md` modification was left alone.
   - Reduced-motion is still fully respected: explicit toggle (`on`) and
     the OS setting both still select the SVG tier. Capability is handled
     where it belongs: WebGL unavailable / context loss falls back to SVG,
     and DPR caps + pause-offscreen keep the canvas cheap.
2. **Tier diagnostics in `components/auri/AuriCharacter.tsx`** — the
   rendered tier is logged once per change (`[AURI] tier=canvas` /
   `tier=svg-reduced-motion` / `tier=svg-failed`) and exposed as
   `data-auri-tier` on the stage wrapper, so a future UAT can tell "SVG
   because reduced-motion" apart from "SVG because the canvas failed"
   from the DOM alone. The error boundary now logs the caught error
   (`[AURI] canvas failed, falling back to SVG tier:`) instead of
   swallowing it silently.
3. **Sidebar text defect (UAT-found):** `lib/holidays.ts` labels no longer
   repeat the Open/Closed prefix rendered by `app/app/page.tsx:1290`.
   `Closed today — X` → `Today — X`; `Closed — weekend` → `Weekend`;
   `Open now — regular session` → `Regular session`;
   `Closed — outside 9:15 a.m.–3:30 p.m. IST` → `Outside 9:15 a.m.–3:30
   p.m. IST`. Rendered line is now e.g. `Market status: Open — Regular
   session` (was `Closed — Closed — outside …` when closed).
4. **Regression script description** (`scripts/regression-smoke.mjs`):
   the `ds-reduced-motion` check's human-readable description updated to
   match the new behavior. No assertion changed.

## Verification (local, post-fix build)

- **Round 3** (`probe-local-fix-verify.json`): default settings →
  `[AURI] tier=canvas`, canvas mounted (160 px buffer at 57 s),
  `data-reduce-motion=false`, **no #418** (the gate fix also clears the
  hydration mismatch on the default path). Toggle `on` →
  `[AURI] tier=svg-reduced-motion`, SVG tier, no canvas — the explicit
  preference still works. (#418 still appears with the toggle explicitly
  ON at first load — pre-existing O1, unchanged; it only fires when the
  user opts into reduced motion.)
- **Market-status line** (live in the probe): `Market status: Open now —
  Regular session` — duplication gone.
- **Regression:** `BASE_URL=http://127.0.0.1:3123 npm run test:regression`
  → **114 passed, 0 failed** (one failure on the first run was the
  registry sync check, fixed by syncing the registry copy).
- **Bundle (gzip-9, QA §7 method):** lazy total **324,075 B** (host
  82,755 + three 186,108 + auri.glb 55,212) vs 324,408 B at 2abb922
  (−333 B, measurement noise); First Load JS **418,704 B** vs 418,260 B
  (+444 B). No new budget is accepted — the 204,800 B budget question
  stays open with the user.

## Still owed

- New Preview deploy of this fix (egress was down at fix time; redeploy
  via Vercel was attempted — see the coordinator's report for the
  outcome) + independent QA re-check on the new Preview + live-browser
  UAT re-run + phone test.
- A direct live probe of the new Preview (GLB 200, Draco 200, canvas
  mounts, `data-auri-tier=canvas`) once egress recovers — the local
  evidence is conclusive about the code path, but the Preview serving
  itself has not been probed end to end.
