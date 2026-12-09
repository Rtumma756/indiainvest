# AURI Phase 3 — Phase 2 Build Report

**Date:** Dec 9, 2026 · **Branch:** `auri-phase3-redesign` (Preview only — NOT merged to `auri-production`, main, or `genie-first-home`) · **Builder:** Phase 2 subagent
**Phase 1 base:** SHIP (QA re-check) — rig `public/auri/auri-v3.glb` (240,840 B Draco, 20 bones, 22 morphs, 11 clips). Old `auri.glb` untouched as fallback.
**Preview URL:** https://indiainvest-r3f0zvegc-rtumma756.vercel.app (deployment `dpl_ACEVHa6ATAA5EcdSWCZfTsKAJDsK`, commit `0dfa5c5`, READY — see §7).

## 1. What was built

### 1.1 State machine — 12 states over the 11 v3 clips

`lib/auri.ts` now defines `AuriState` = the 11 clip states + `sleeping` (no clip; renders as the idle clip + eyes held closed + dimmed). Loops: idle, listening, thinking, researching, speaking, explaining. One-shots: greeting, positive, negative, error, goodbye.

| State | Clip | Loop / one-shot | Driven by (real Genie event) | Notes |
|---|---|---|---|---|
| idle | idle | loop | `session.opened`, default | Relaxed float; blinks baked in clip |
| greeting | greeting | once | Controller mount, `wake` after sleep | Warm smile + wave; plays once on mount |
| listening | listening | loop | `listening.started` | Head tilt, attentive eyes |
| thinking | thinking | loop | `thinking.started`, `tool-call.finished` | Hand near chin; chest bars stagger 0→1 over 1.6 s; antenna-tip pulse |
| researching | researching | loop | `tool-call.started` (300 ms min-hold) | Hand reaches to the in-GLB holo panel (panel scale is clip-driven: 1.0 only in researching, 0.001 otherwise) |
| speaking | speaking | loop | `model-speech.started` (no tool this turn) | RMS-driven mouth + speech-energy head nod |
| explaining | explaining | loop | `model-speech.started` (tool-backed turn) | Points to the side, as if at charts |
| positive | positive | once | `research-ready`, `market-signal` (Risk-on flip) | Smile + upward V; 2.5 s gold particle burst |
| negative | negative | once | `market-signal` (Risk-off flip) | Calm concerned expression, no panic |
| error | error | once | `warning` | Apologetic expression + reassuring open palm |
| goodbye | goodbye | once | `session.ended` (user) | Wave + procedural golden-particle dissolve (see §1.3) |
| sleeping | idle clip | — | `session.ended` (idle) | Eyes held closed (blink morphs = 1.0), dimmed |

Old 7 states mapped: IDLE→idle, THINKING→thinking, SPEAKING→speaking, HAPPY/SUCCESS→positive, CURIOUS→researching, REASSURING→error, ALERT→negative. `app/auri-lookdev/page.tsx` needed no change (it maps over the state list; the 12-state list just adds buttons).

**Event mapping is real Genie events only** — no changes to `components/Genie.tsx` were needed; all emits already existed in `lib/auri-events.ts` / `lib/genie-live.ts` / `lib/audio-playback.ts`. One new bus event added: `market-signal` `{sentiment, source: "regime"}`, emitted by a mount-guarded `useEffect` on `regime.label` in `app/app/page.tsx` (Risk-on flip → positive, Risk-off flip → negative; never on mount; Mixed/No data never fires).

### 1.2 Crossfading — no snapping, with a found-and-fixed three.js trap

- Persistent ↔ persistent: `crossFadeTo` over 0.3 s. Probe trajectory (listening→thinking, fine stepper): `0.83/0.17 → 0.6/0.4 → 0.44/0.56 → 0.27/0.73 → 0.1/0.9 → 1.0` — smooth, intermediate weights throughout.
- One-shot return uses a **pre-finish blend-back**: a finished LoopOnce action is deactivated by the mixer the moment it ends, so crossfading *after* it finishes would snap. The blend-back starts while the one-shot still has ~0.35 s to run.
- **Bug found in the first blend-back implementation (fixed this round):** a plain `crossFadeTo` back schedules `fadeOut` on the one-shot, and three r187 disables a faded-out action when its fade completes (`_updateWeight`), freezing its time ~0.05 s before its end — the `finished` event never fires, `oneShotName` sticks forever, and every later persistent clip plays at weight 0. **Fix:** the blend-back drives the two weights *manually* each frame (`progress = clamp01(1 − (remaining − 0.05) / 0.3)`; one-shot 1→0, persistent 0→1) with no fade interpolant on the one-shot, so it finishes naturally and fires `finished`. The finished handler only pins the persistent at weight 1 (dt-spike safety net); a never-started blend-back falls back to `blendToPersistent()` (`reset()` re-enables a faded-out action — verified in a node harness against three 0.187.0).
- Anticipation / follow-through: decaying settle wobble on Root float on persistent changes; speech-energy head nod (additive, mouth × 0.04 × sin 2.2 Hz). Chest-bar stagger + antenna pulse in thinking (per-state `CHEST_INTENSITY` / `EYE_BRIGHTNESS` tables).

### 1.3 Goodbye dissolve (procedural)

While the goodbye one-shot owns the pose, `dissolve` 0→1 fades the cloned fade materials (opacity scaled by base; transparent toggled only while dissolving; authored BLEND materials stay transparent) and particles flare then fade with it. After the one-shot ends the figure re-materializes (tau 0.35 s). Probe: dissolve 0.55 mid-wave, 0.89 mid-arc, back to 0.02 / 0 after.

### 1.4 Speaking — audio-synchronized mouth/gestures

- **Analyser path (Live + cloud TTS, via existing `registerAuriAnalyser`):** RMS → mouth_open, fast attack / ~120 ms release, noise-floor calibration in the first 200 ms. The clip's own viseme cycle is kept and RMS sets amplitude. Oscillator probe (real `AnalyserNode`, 180 Hz + 3 Hz LFO, gain 0 after analyser, cloud-tts path): RMS max 0.6269, mouth max 1.0, mouth mean 0.968, mouth std 0.059 (real variance, not frozen), mouth 0 after stop.
- **speechSynthesis path:** per-word envelope + 7-viseme table (`visemeForWord`, CH→IH). Word-boundary simulation (`"Reliance looks strong today"`): mouth max 0.654, viseme max 0.698; samples decay 0.654 → 0.066 → 0.007 → 0 between words.
- **Morph layers are additive, applied AFTER `mixer.update`:** mouth_open = RMS / word-envelope / time-envelope added on the clip value; visemes added ONLY on the speech-synthesis path. Blink is clip-owned (idle/speaking bake blinks); the controller writes blink ONLY for sleeping (held 1.0).
- **Time-envelope fallback:** >500 ms analyser silence mid-speech logs `[AURI] analyser unavailable mid-speech — TIME_ENVELOPE_FALLBACK` once (console.warn). Seen once in the probe's Talk arc, where `model-speech.started` fires with no analyser — honest fallback, not a failure.
- iOS/Safari voice rules unchanged (push-to-talk on iOS, continuous + restart on desktop, mic priming, 15 s watchdog — existing Genie pipeline, untouched).

### 1.5 SFX — `lib/auri-sfx.ts` (new)

Web Audio synth only, no samples, no vendor, no spending. Quiet sine/triangle tones (peak gain 0.02–0.06), lazy AudioContext, gesture-gated, silent no-op on failure; thinking throttled to once per 5 s. `setAuriSfxEnabled` probe hook.

### 1.6 Hero integration (expand / minimize)

- `GenieFace` takes a new `panelOpen` prop, wired from App's existing `genieOpen` state through `DashboardView`. Panel open → 160 px hero figure; panel closed (browsing) → 76 px floating assistant (`.genie-hero-mascot-mini`, fixed bottom-right above the Ask Genie fab, tap → opens Genie). Same canvas instance, no reload; size via `AuriCharacter size?: number` prop; SVG cover scales with size.
- **Diagnostics removed from the hero path:** `lib/auri-diag.ts` deleted; `GenieFace` readout div and `AuriCharacter` diag effect removed (console-only tier logging kept). Hero at 390 px: no `auri-diag` in DOM, mascot has `genie-hero-mascot-mini` while browsing, expanded class once the Genie panel opens via the fab. Probe confirmed both states + canvas tier rendering.

### 1.7 Bundle — levers applied, target still missed

- Dropped `@react-three/drei` (only `useGLTF` was used, in `AuriRiggedModel.tsx`). The v3 loader uses `useLoader(GLTFLoader, …)` from `@react-three/fiber` + `three/addons` `GLTFLoader`/`DRACOLoader`; the decoder WASM comes from `/draco/` fetched lazily. drei is left in `package.json` (unimported; uninstall is cleanup, not done).
- **Live lazy JS (local prod build, wire transfer):** three chunk `2yfbilphd0rvb.js` 188,043 B + AuriCharacter/fiber/loaders chunk `31w5lb_jc_652.js` 79,007 B = **267,050 B** (build-output gzip-9: 186,108 + 78,517 = 264,625 B). Down 14,126 B vs fix8's 281,176 B; **still 62,250 B over the ≤204,800 B target.** Draco wrapper adds 12,048 B on GLB load; GLB gzip-9 64,256 B → full lazy payload ≈ 343 KB. Full trim is Phase 3; Phase 2 did not regress the budget.
- **Live lazy JS on the Preview (§7):** curl gzip — three `0e0tdl7rt7rm-.js` 188,881 B + AuriCharacter `3pqip2gutzz7q.js` 79,515 B = **268,396 B**; browser-observed (Brotli, probe `jsTransfers`) — 192,723 + 82,021 = **274,744 B**. GLB 62,953 B (browser) / 65,749 B (curl gzip); Draco wrapper 12,100 B; Draco WASM 60,862 B. Same verdict: ~64–70 KB over target; Phase 3 trim owed.

### 1.8 Kept from fix8

Lighting (ambient 0.40, warm key 1.7, rim 1.0, exposure 1.0), particles ON in idle (opacity 0.5), float ±0.2 u, head yaw ±4°, turntable ±12°, fill/stddev/motion bars. Regression 114/0 green (see §4).

## 2. Files changed

| File | Change |
|---|---|
| `lib/auri.ts` | Rewritten: 12 states, `AURI_CLIP_STATES`, `AURI_ONE_SHOT_STATES`, `isAuriOneShot`, `auriClipForState`, ready→positive mapping |
| `components/auri/AuriAnimationController.ts` | v3 rewrite: state machine, event handling, manual-weight blend-back, dissolve, morph layers, chest/antenna, SFX hooks |
| `components/auri/AuriRiggedModel.tsx` | v3 GLB, no drei, `AuriRigHandles` (morphMeshes, eye/chest/antenna material clones, fadeMaterials) |
| `components/auri/AuriScene.tsx` | Particles fade with `controller.dissolve` |
| `components/auri/AuriCharacter.tsx` | `size` prop, diag removal, SVG cover scales with size |
| `components/GenieFace.tsx` | Diag removal, `panelOpen` prop, mini mode, dynamic-import catch now console-only |
| `app/app/page.tsx` | `genieOpen` prop through DashboardView, regime `market-signal` effect, `emitAuriEvent` import |
| `app/globals.css` | `.genie-hero-mascot-mini` + mobile offset |
| `lib/auri-events.ts` | Added `market-signal` event |
| `lib/auri-sfx.ts` | **New** — Web Audio synth SFX |
| `lib/auri-diag.ts` | **Deleted** (only GenieFace + AuriCharacter used it) |
| `app/auri-v3-preview/page.tsx` | Rewritten: hosts the real production path (`AuriCharacter` + controller, 480 px stage), 11 state buttons + sleeping via `driveState()`, simulated Genie event buttons (real bus, labelled simulated), oscillator speech probe, word-boundary simulation, readout with frame counter + mouth + RMS + dissolve, `window.__AURI_V3_PROBE__` hook |
| `docs/auri-lookdev/qa-phase3/phase2-probe/` | **New** — `probe-driver.mjs`, `probe-driver.log`, `probe-report.json`, stills, `beginframe-test.mjs` scratch |

Diff stat (code commit): 11 files, +955 / −631.

## 3. Verification — probe (headless Chromium, CDP, SwiftShader)

Full log: `docs/auri-lookdev/qa-phase3/phase2-probe/probe-driver.log`; machine report: `probe-report.json`. Exit 0, no failed responses. **The whole probe was run twice — against the local prod build (port 3101) and against the live Preview (§7) — with identical outcomes.** Preview numbers are quoted where they differ; Preview evidence: `phase2-probe/preview/` (log, report, stills).

### 3.1 All 11 states + sleeping (driveState)

| State | Result |
|---|---|
| idle, listening, thinking, researching, speaking, explaining | Each runs exactly its clip at weight 1 (`idle@1`, …) |
| sleeping | Renders on `idle@1`, blink morphs L/R = 1.0 (eyes held closed) |
| greeting, positive, negative, error | Mid: one-shot active at weight 1; end: `oneShot: null`, only `idle@1` running |
| goodbye | Mid: dissolve 0.55, `goodbye@1`; end: dissolve 0.02, `oneShot: null`, `idle@1` |

### 3.2 Crossfade trajectory (fine stepper, listening→thinking)

Local: `listening@0.83 + thinking@0.17` → `0.6/0.4` → `0.44/0.56` → `0.27/0.73` → `0.1/0.9` → `thinking@1`. Preview: same ramp (`0.83/0.17 → 0.67/0.33 → 0.5/0.5 → 0.47/0.53 → 0.31/0.69 → 0.14/0.86 → 1.0`); its first sample reads `listening@1 + thinking@1` (the stepper's first beginFrame caught both at weight 1 before the fade interpolant's first update — sampling artifact, not a defect). Smooth, no snap.

### 3.3 Simulated Talk arc (real event bus)

`session.opened`→idle → `listening.started`→listening → `user-turn.final`→listening → `thinking.started`→thinking → `tool-call.started`→researching (after 300 ms min-hold) → `tool-call.finished`→thinking (tool-backed flag set) → `model-speech.started`→**explaining** (tool-backed, not speaking) → `model-speech.ended`→listening → `research-ready`→listening (positive one-shot fired; snapshot taken after its 1.5 s window) → `warning`→listening + `error` one-shot → `session.ended` (user)→`goodbye` one-shot, dissolve 0.89 mid, 0 after → `session.ended` (idle)→sleeping, blink = 1 → `wake`→`greeting` one-shot.

**Probe artifact (not a bug):** the arc's goodbye/wake snapshots show persistent state `thinking` — `session.ended` clears the event-driven state, exposing the probe page's prop state, which the crossfade section had left at `thinking`. In the hero the prop is `mapGenieFaceStateToAuri(state)` (idle when not in session), so goodbye plays over idle there, as designed.

### 3.4 Speaking sync

- Oscillator (real AnalyserNode): RMS max 0.6269 (local) / 0.6219 (Preview), mouth max 1.0, mouth mean 0.968, std 0.059 (local) / 0.105 (Preview), mouth 0 after stop. **Pass.**
- Word boundaries (`"Reliance looks strong today"`, speech-synthesis path): mouth max 0.654 (local) / 0.75 (Preview), viseme max 0.698 (local) / 0.8 (Preview). **Pass.**
- Console: zero errors. Two warnings only: `THREE.Clock` deprecation (three r187; library-internal — no `Clock` usage in app code; R3F/three interop, candidate for Phase 3) and the single expected `TIME_ENVELOPE_FALLBACK` (see §1.4).

### 3.5 Hero (390 px viewport)

- Browsing: class `genie-hero-mascot genie-hero-mascot-mini`, no `auri-diag` in DOM, canvas tier rendering. **Pass.**
- Panel open via fab: class `genie-hero-mascot` (expanded), panel text confirms Genie panel open. **Pass.**
- Stills: `20-hero-browsing-390.png`, `21-hero-panel-open-390.png`.

## 4. Regression

`BASE_URL=http://localhost:3101 npm run test:regression` → **114 passed, 0 failed** (against the new build, after the blend-back fix).

## 5. Build

`npm run build` clean (rebuilt after the blend-back fix; local prod server on port 3101 serves the new build).

## 6. What was NOT verified (say plainly)

- **Real-voice RMS mouth sync on live / cloud-TTS paths** — only the oscillator probe simulates it (real AnalyserNode, synthetic tone). A live Genie voice session is needed to confirm mouth sync against real speech.
- **Speech-synthesis word-boundary mouth on a real utterance** — only scripted boundaries probed.
- **Market-signal one-shots in production** — the `regime.label` flip effect is wired but not exercised against a live regime change.
- **Phone test in real Safari** — final proof, owed by the user (not claimed here).
- **Preview deploy** — done, §7 (live probe re-run passed; see the probe-environment note there).
- **Independent QA has not run on Phase 2** — builder's probe only.

## 7. Preview deploy

- Branch: `auri-phase3-redesign` (pushed; Vercel Git integration built the Preview).
- Preview URL: **https://indiainvest-r3f0zvegc-rtumma756.vercel.app** (deployment `dpl_ACEVHa6ATAA5EcdSWCZfTsKAJDsK`, commit `0dfa5c5`, state READY). Branch alias `https://indiainvest-git-auri-phase3-redesign-rtumma756.vercel.app` also returns 200. Diagnostic page: `/auri-v3-preview` (unlinked). **Nothing merged to production** — `auri-production`, main, and `genie-first-home` untouched.
- Live lazy JS on Preview: curl gzip — three `0e0tdl7rt7rm-.js` 188,881 B + AuriCharacter `3pqip2gutzz7q.js` 79,515 B = **268,396 B**; browser-observed (probe `jsTransfers`) — 192,723 + 82,021 = **274,744 B**. Still ~64–70 KB over the ≤204,800 B target (see §1.7).
- Live GLB transfer: 62,953 B (browser) / 65,749 B (curl gzip); Draco wrapper 12,100 B; Draco WASM 60,862 B.
- Full probe re-run against the Preview (§3): identical pass — all 11 states + sleeping, crossfade, Talk arc, oscillator, word boundaries, hero 390 px; zero failed responses.
- Probe-environment note (for future runs): headless Chrome in this VM cannot reach external hosts directly — it needs the egress proxy, which Chrome cannot take with credentials (`ERR_NO_SUPPORTED_PROXIES`). The probe driver now accepts `PROBE_BASE` (default localhost:3101) and `PROBE_PROXY` (a no-auth forward proxy URL; a throwaway local forwarder at `/tmp/auri-forward-proxy.mjs` adds `Proxy-Authorization` from the runtime env) plus `--ignore-certificate-errors` when a proxy is set. Also: stale headless-Chrome processes on the CDP port make the driver talk to an old instance — kill them by PID before a run (`ps aux | grep chrome-linux64`, never `pkill -f` with the pattern in the same command line, or the shell kills itself).

## 8. Known issues / follow-ups for Phase 3

1. Lazy JS 267,050 B vs ≤204,800 B target — full trim is Phase 3 (drei uninstall, further splitting; the three chunk dominates at 188 KB).
2. `THREE.Clock` deprecation warning in console (library-internal; no app-code usage). Consider R3F upgrade in Phase 3.
3. `research-ready` positive one-shot: fires correctly (dedicated one-shot test), but the arc snapshot missed its 1.5 s window — probe timing only, not a product gap.
