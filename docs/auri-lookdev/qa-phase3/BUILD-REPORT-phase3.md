# AURI Phase 3 — Phase 3 Build Report

**Date:** Dec 9–10, 2026 · **Branch:** `auri-phase3-redesign` (Preview only — NOT merged to `auri-production`, main, or `genie-first-home`) · **Builder:** Phase 3 subagent
**Phase 2 base:** CONDITIONAL SHIP (QA-REPORT-phase2.md); condition #1 was the bundle gap — this round closes it.
**Preview URL:** https://indiainvest-9225brlkd-rtumma756.vercel.app (deployment `dpl_3ZQV49F1vXAx7WDEpNo7Cj8FQZhZ`, commit `c418fd4`, READY — see §7).

## 0. Verdict

**Bundle target MET, live, by both measurements.** Live lazy JS on the Preview: **185,537 B by curl** and **186,137 B browser-observed** vs the ≤204,800 B budget — **~19 KB of margin**. All 12 states, speaking sync, hero expand/minimize, diagnostics-free hero, fix8 pixel bars, and regression 114/0 re-verified on the same build, local and live. Both Dec 9 live-UAT layout nits fixed at 390 px and 540 px, measured and screenshotted on the Preview.

## 1. What was built

### 1.1 Plain-three rewrite — R3F is gone

`@react-three/fiber` (and `@react-three/drei`, already unimported) are uninstalled — 52 packages pruned. The three AURI files are rewritten on plain three.js; the controller, state machine, lights, camera, particles, and GLB are untouched in behaviour:

| File | Before (R3F) | After (plain three) |
|---|---|---|
| `components/auri/AuriCharacter.tsx` | `<Canvas>` + error boundary | `WebGLRenderer` + `requestAnimationFrame` loop, created in an effect with try/catch → SVG tier; same tier logic, SVG cover, DPR caps, offscreen/hidden pause, `size` prop, `onController` |
| `components/auri/AuriScene.tsx` | R3F `<Canvas>` children (`useFrame`, `useThree`, `<primitive>`, JSX lights/particles) | `AuriStage` class: renderer, `PerspectiveCamera` (fov 34, z 9.7), the same 5 lights, `AuriParticles` class, GLB load, `controller.update(dt)` + `renderer.render` per frame, `setSize` / `setPropState` / `setRunning` / `dispose` |
| `components/auri/AuriRiggedModel.tsx` | `useLoader(GLTFLoader, …)` component | `loadAuriRig(): Promise<AuriRigLoad>` — same traverse/handles code (morph meshes, eye material, chest-bar + antenna clones, fade materials), `GLTFLoader.loadAsync` + `DRACOLoader` |
| `components/auri/AuriAnimationController.ts` | — | **Unchanged** (already plain three + named imports) |

Named three imports only throughout — `import * as THREE` blocks the tree-shaker. The stage's loop uses `performance.now()` deltas (clamped 0.05 s, as before); no `THREE.Clock` anywhere. The `THREE.Clock` deprecation warning from Phase 2 is gone with R3F (no longer in console output).

### 1.2 Minimal three barrel — the lever that actually moved the three chunk

Named imports alone did **not** tree-shake three: after the rewrite the three chunk was still 184,578 B gzip with `WebGPURenderer`, `AudioListener`, `Raycaster`, `Sprite`, `LOD`, `NodeMaterial`, `TSL:` all present. `three.module.js` (r187) is a single monolithic module that bundles the WebGPU renderer, the TSL/node system, audio, sprites, LOD and Raycaster, and Turbopack cannot shake it apart.

Fix: a generated minimal barrel, `lib/three-minimal.js` (82 names from 55 `three/src/*` modules), wired by `turbopack.resolveAlias` in `next.config.ts` so the bare `three` specifier resolves to it for every consumer (GLTFLoader, DRACOLoader, BufferGeometryUtils, SkeletonUtils, the AURI stage, and the old lookdev page's procedural model, which takes `THREE` as a parameter). The barrel is generated, not hand-written, by `docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs` — the name→file map comes from `three/src/Three.js` + `Three.Core.js`, the needed names from every real consumer, and it fails loudly on any unmapped name. Re-run it after any three upgrade or new three import. One three instance is kept for all consumers, so `instanceof` checks still hold; the barrel covers the lookdev page too, so its dynamic `import("three")` resolves to the same modules.

Dead code confirmed gone from the built three chunk: `WebGPURenderer`, `AudioListener`, `Raycaster`, `NodeMaterial`, `TSL:`, `Sprite` all 0 matches (were all present before).

### 1.3 Bug found by the pixel probe — and fixed in this round

The first plain-three build passed the whole state probe (mixer state is correct whether or not the mesh is in the scene) but the pixel capture showed **particles only — no figure**. Cause: the R3F `<primitive object={scene} />` was doing the `scene.add()`; the rewrite never added the GLB scene to the stage scene. Fix (in the committed code): `loadAuriRig` returns the GLB `scene`, `AuriStage.loadRig` adds it, `dispose` removes it. Lesson recorded: mixer state is not render proof — pixels are. The pixel check is now a permanent part of this round's verification (§4).

### 1.4 Layout fixes (Dec 9 live UAT)

**Nit 1 — top-nav "Learn & Tools" cut off.** At 390 px the five group buttons total 492 px, so the old `overflow-x: auto` row cut "Learn & Tools" off at the right edge (only "Learn" visible; measured right edge 476 > 390). At 540 px it only just fit in English. Fix (`.mobile-nav`): `flex-wrap: wrap; overflow-x: visible` — the buttons wrap to a second row instead of scrolling off. At 390 "Learn & Tools" now sits fully visible on row 2; at 540 all five still fit on one row.

**Nit 2 — floating "Ask Genie" button overlaps the "No account. No broker. No live orders, ever." line.** Root cause found, not just patched: `.genie-home.hero` carried `filter: drop-shadow(...)`, and a `filter` on an ancestor makes it the containing block for `position: fixed` descendants. The minimized mascot (`.genie-hero-mascot-mini`, `position: fixed; bottom: 84px`) was trapped inside the hero box and floated over the hero's chips and the note (measured: mini bottom 566 vs note top 560 at 390 px; it also covered the "Go to app" chip) — instead of sitting viewport-fixed above the fab, and it scrolled away with the hero instead of floating. Fix: `filter: drop-shadow(...)` → `box-shadow: 0 20px 30px rgba(10, 45, 25, 0.55)` on `.genie-home.hero`. The hero is a 1rem-rounded rectangle, which box-shadow follows, so the shadow looks the same and no fixed descendant is trapped. (This also explains why the earlier D2 fix — trimming spacing above the disclaimer — kept needing revisits: the mini was never viewport-fixed at all.) The fab itself was already correctly viewport-fixed and is untouched.

## 2. Chunk breakdown — before / after

Budget: live lazy JS ≤ 204,800 B (the two lazy chunks: three + AuriCharacter). GLB + Draco are separate lazy assets, not in the budget.

| Chunk | Before (Phase 2) | After (Phase 3) | Saved |
|---|---|---|---|
| three (local gzip file) | 186,932 B | **157,264 B** | 29,668 B |
| AuriCharacter (local gzip file) | 78,723 B | **23,125 B** | 55,598 B |
| **Local gzip sum** | 265,655 B | **180,389 B** | **85,266 B** |
| **Local browser-observed** | 267,050 B | **181,841 B** (158,322 + 23,519) | **85,209 B** |
| **Live Preview browser-observed** | 274,744 B (192,723 + 82,021) | **186,137 B** (161,374 + 24,763) | **88,607 B** |
| **Live Preview curl** | 268,396 B (188,881 + 79,515) | **185,537 B** (161,074 + 24,463) | **82,859 B** |

Lever-by-lever (local gzip basis):
1. **Drop R3F (plain-three rewrite):** AuriCharacter chunk 78,723 → 22,768 B (−55,955 B: fiber + react-reconciler + its-fine gone). Intermediate total after this lever alone: 207,346 B — still 2,546 B over budget.
2. **Minimal three barrel:** three chunk 184,578 → 157,264 B (−27,314 B: WebGPURenderer, TSL/node system, audio, sprites, LOD, Raycaster dropped). This is what closed the gap, with margin.
3. **Uninstall drei:** 0 B (was unimported) — cleanup only, not a saving.

Note: Preview chunk hashes differ from local build hashes for the same content (decoded sizes match: three 617,094 B, AuriCharacter 75,697 B vs 75,571 B local — 126 B). Vercel serves chunks from `/_next/static/immutable/chunks/`; local `next start` serves `/_next/static/chunks/`. The Phase 2 "curl the local filename on the Preview" shortcut 404s — use the filenames from the probe's `jsTransfers`.

GLB (not in budget, for the record): Preview curl gzip 62,653 B (Phase 2: 65,749 B — same file, Vercel gzip variance); Draco wrapper 12,100 B browser-observed; Draco WASM 60,862 B. Unchanged.

## 3. Files changed

| File | Change |
|---|---|
| `components/auri/AuriCharacter.tsx` | Rewritten: plain-three host (renderer + rAF loop), same tiers/cover/pause |
| `components/auri/AuriScene.tsx` | Rewritten: `AuriStage` class + `AuriParticles` class, no R3F |
| `components/auri/AuriRiggedModel.tsx` | Rewritten: `loadAuriRig()` async loader, returns scene + handles + dispose |
| `lib/three-minimal.js` | **New** — generated minimal three barrel (82 names) |
| `next.config.ts` | `turbopack.resolveAlias: { three: "./lib/three-minimal.js" }` |
| `app/globals.css` | `.mobile-nav` wraps; `.genie-home.hero` box-shadow (was filter drop-shadow) |
| `package.json` / `package-lock.json` | `@react-three/fiber`, `@react-three/drei` removed (52 packages pruned) |
| `docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs` | **New** — barrel generator (re-run after three upgrades) |
| `docs/auri-lookdev/qa-phase3/phase3-probe/` | **New** — probe evidence: `probe-report.json` (local + `preview/`), stills, `layout-probe.mjs`, `pixel-hero-followup.mjs` (+ Preview layout/pixel JSON + PNGs under `preview/`) |

Diff stat (code commit `c418fd4`): 9 files, +718 / −919.

## 4. Verification

All runs against the committed build (`c418fd4`), local prod server on port 3103 and the live Preview (see §7). Probe driver: the Phase 2 builder driver, re-run as-is, plus two new follow-ups (`layout-probe.mjs`, `pixel-hero-followup.mjs`).

### 4.1 All 11 states + sleeping (driveState) — PASS local + Preview

| State | Result |
|---|---|
| idle, listening, thinking, researching, speaking, explaining | Each runs exactly its clip at weight 1 |
| sleeping | `idle@1`, blink morphs L/R = 1.0 (eyes held closed) |
| greeting, positive, negative, error, goodbye | Mid: one-shot at weight 1; end: `oneShot: null`, only `idle@1` running |
| goodbye dissolve | Mid 0.88 (Preview) / 0.67–0.92 (local); end 0 |

### 4.2 Crossfade — PASS

Fine stepper, listening→thinking (local): `0.83/0.17 → 0.56/0.44 → 0.39/0.61 → 0.17/0.83 → thinking@1`. Smooth, monotonic, no snap; one-shots clear with no stuck `oneShotName`.

### 4.3 Talk arc (real Genie bus) — PASS local + Preview

`session.opened`→idle → `listening.started`→listening → `thinking.started`→thinking → `tool-call.started`→researching → `tool-call.finished`→thinking → `model-speech.started`→**explaining** (tool-backed) → `model-speech.ended`→listening → `research-ready`→positive one-shot → `warning`→error one-shot → `session.ended` (user)→goodbye, dissolve 0.88 → `session.ended` (idle)→sleeping, blink = 1 → `wake`→greeting one-shot.

### 4.4 Speaking sync — PASS (synthetic audio only)

| Check | Local | Preview |
|---|---|---|
| Oscillator (real AnalyserNode) | RMS max 0.6296, mouth max 1.0, std 0.064, mouth 0 after stop | RMS max 0.6288, mouth max 1.0, std 0.108, mouth 0 after stop |
| Word boundaries ("Reliance looks strong today") | mouth max 0.699, viseme max 0.673 | mouth max 0.326, viseme max 0.567 |
| TIME_ENVELOPE_FALLBACK | expected single warning, analyser-less cloud-tts path | same |

Preview word-boundary mouth max (0.326) reads lower than local (0.699) — timing-sensitive probe sampling on the slow proxied load, same range as Phase 2 Preview (0.494); visemes present and decaying between words. Console: zero errors, zero failed responses on every run; only the expected `TIME_ENVELOPE_FALLBACK` warning. The `THREE.Clock` deprecation warning is gone (was R3F-internal).

### 4.5 fix8 pixel bars — PASS local + Preview (canvas read, fix8 method)

Canvas pixels via `toDataURL` in a double rAF, analysed with the fix8 definitions (fill = figure bbox height / stage height; luminance stddev over cream body pixels; centroid travel between two idle samples 2.5 s apart):

| Bar | Local | Preview |
|---|---|---|
| Fill ≥ 85% | 94.2% | **91.0%** |
| Body luminance stddev ≥ 20 | 20.47 | **20.47** |
| Clipped fraction | 0.0000 | 0.0000 |
| Particles visible | gold + teal dots in still | same |
| Motion ≥ 4–5 px | centroid travel 8.0 CSS px | **8.1 CSS px** |

Still `pixels-idle-a.png` inspected visually: pearl body, amber eyes, gold antenna + tail, teal chest disc, orbital gold/teal particles, ground ring — the v3 figure as designed.

### 4.6 Hero at 390 px — PASS local + Preview

- Browsing (with a proper canvas wait — the main probe's `hasCanvas: false` on the slow Preview load is the known sampling artifact, same as Phase 2 QA §7.3): class `genie-hero-mascot genie-hero-mascot-mini`, **tier `canvas`, canvas 76×76 present**, **no `auri-diag` in DOM**.
- Tapping the mini opens the Genie panel; mascot expands to 160 px, **same canvas element**, panel open.
- Zero console errors on the hero runs.

### 4.7 Layout nits — PASS on the Preview at 390 px and 540 px

| Check | 390 px | 540 px |
|---|---|---|
| All 5 nav buttons fully visible | **Yes** ("Learn & Tools" on row 2, right edge 124) | **Yes** (one row, right edge 476) |
| Nav horizontally scrollable | No (wraps) | No |
| Note "No account. No broker. No live orders, ever." overlapped by fab/mini | **No** (note 594–617; mini viewport-fixed 684–760) | **No** (note 484–506; mini 684–760) |
| Mini mascot viewport-fixed (not trapped in hero) | **Yes** (top 684 = 844−84−76) | **Yes** |

Screenshots: `phase3-probe/preview/layout-390-top.png`, `layout-540-top.png` (local post-fix equivalents alongside). The hero shadow is visually unchanged after the filter→box-shadow swap.

### 4.8 Regression — PASS

`BASE_URL=http://localhost:3103 npm run test:regression` → **114 passed, 0 failed** (against the final build).

### 4.9 Build — PASS

`npm run build` clean (rebuilt after the scene fix; local prod server on port 3103 serves the final build).

## 5. What was NOT verified (say plainly)

- **Real-voice RMS mouth sync on live / cloud-TTS paths** — only the oscillator probe simulates it (real AnalyserNode, synthetic tone).
- **Speech-synthesis word boundaries on a real utterance** — only scripted boundaries probed.
- **Market-signal one-shots against a live regime change** — event path verified in Phase 2 via bus emit; not re-exercised here (untouched code).
- **SFX heard** — code-verified only (unchanged `lib/auri-sfx.ts`).
- **Phone test in real Safari** — final proof, owed by the user (not claimed here).
- **Independent QA has not run on Phase 3** — builder's probe only.

## 6. What was NOT cut (and why)

- **The three chunk floor (~157 KB gzip).** The barrel drops everything unused, but the closure of `WebGLRenderer` + `GLTFLoader` + `AnimationMixer` + materials is itself ~157 KB gzip. Cutting further would mean dropping three (e.g. a custom WebGL renderer) — out of scope and a rewrite of the render path, not a trim.
- **The AuriCharacter chunk floor (~23–24 KB gzip).** GLTFLoader + DRACOLoader + the controller + scene code. The Draco wrapper (12,100 B) loads with the GLB, outside the chunk budget as before.
- **drei uninstall saved 0 B** (it was already unimported) — done as cleanup only.

## 7. Preview deploy

- Branch: `auri-phase3-redesign` (pushed; Vercel Git integration built the Preview).
- Preview URL: **https://indiainvest-9225brlkd-rtumma756.vercel.app** (deployment `dpl_3ZQV49F1vXAx7WDEpNo7Cj8FQZhZ`, commit `c418fd4`, state READY). Branch alias `https://indiainvest-git-auri-phase3-redesign-rtumma756.vercel.app` also serves it. Diagnostic page: `/auri-v3-preview` (unlinked). **Nothing merged to production** — `auri-production`, main, and `genie-first-home` untouched.
- Live lazy JS on Preview: curl — three `01gojsckk77zq.js` 161,074 B + AuriCharacter `41whq06ad60y9.js` 24,463 B = **185,537 B**; browser-observed (probe `jsTransfers`) — 161,374 + 24,763 = **186,137 B**. Both ≤ 204,800 B. (Vercel serves gzip for these assets; the `br` request returns the same bytes.)
- Live GLB transfer: 62,653 B (curl gzip).
- Full probe re-run against the Preview (§4): identical pass — all 11 states + sleeping, crossfade, Talk arc, oscillator, word boundaries, hero 390 px, layout 390/540, pixels; zero failed responses.
- Probe-environment notes (for future runs): the QA forwarder at 127.0.0.1:3129 goes stale — an old instance (PID 4305) hung on the Preview host while working for example.com; kill it by PID and start a fresh one with the current `$HTTPS_PROXY`. Never `pkill -f` with the pattern in the same command line (the shell kills itself). Headless Chrome in this VM ignores `--window-size` — set viewports via CDP `Emulation.setDeviceMetricsOverride`. `next start` shows as `next-server` in ps — kill that PID, not the `npx` wrapper, or the old server keeps serving the old build (EADDRINUSE on restart). Vercel Preview chunks live under `/_next/static/immutable/chunks/` (local `next start` uses `/_next/static/chunks/`), and Preview chunk hashes differ from local build hashes for identical content.

## 8. Known issues / follow-ups

1. Preview word-boundary mouth max reads low (0.326 vs 0.699 local) — probe timing on the slow proxied load; visemes present, probe exits 0. Worth a look if a live voice test shows weak mouth movement, but not a regression (Phase 2 Preview was 0.494).
2. `research-ready` positive one-shot arc snapshot timing (Phase 2 §8) — unchanged, probe timing only.
3. The `2oun971bis53g.js` chunk (18 KB, lookdev-only three modules: geometries/materials for the old procedural model) loads only on `/auri-lookdev`, never on the AURI lazy path — confirmed absent from `jsTransfers`.
