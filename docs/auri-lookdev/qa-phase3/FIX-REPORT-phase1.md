# AURI Phase 3 redesign — Phase 1 FIX REPORT (QA conditions)

- **Scope:** repo `~/workspace/indiainvest`, branch `auri-phase3-redesign`,
  closing every condition in `QA-REPORT-phase1.md` (verdict CONDITIONAL
  SHIP, Dec 9, 2026). Fix commit: `3134867` (base `c5ba5fd` + build
  record `03b4b60`).
- **Date:** Dec 9, 2026. All probe outputs under
  `docs/auri-lookdev/qa-phase3/fix-probe/` (this report's evidence folder).
- **Preview only** — no merge into `auri-production`, main,
  `genie-first-home`, or the Phase 1 Preview; no production deploy.
  Always free, no new spending.

## Result

All five assigned items are fixed and re-verified. Validator **153/153
green** (was 151 — the +2 are new idle blink-wiring checks). three.js
load green (11 clips, 22 morphs, zero console errors). Pixel bars
re-proven with my own probe. `npm run build` clean. Regression
**114/0** (105 static + 9 live) against the local prod build — the two
feed checks that timed out for QA answered this run, so F5 closes as
green, not as an environmental acceptance.

## What was fixed

### F1 (blocking) — idle now blinks

- `build_auri_v3.py`: new `idle_morphs(t)` — two IRREGULAR blinks per
  6 s loop, centres 1.75 s and 4.375 s (gaps 2.625 s / 3.375 s across the
  seam), half-width 0.15 s, peak 1.0, both eyes together. Idle sampling
  tightened dt 0.25 → 0.125 so the peaks land on keys (the 0.25 grid
  would have sampled a 0.15 s bump to a 0.63 peak at best).
- GLB JSON (independent parse, no Blender): idle `AuriEye_L`/`AuriEye_R`
  blink keys peak **1.0 at 1.77 s and 4.40 s** (exporter +1-frame shift
  from 1.75/4.375), neighbours 0.07 — exactly the designed blinks.
  49 keys per eye channel; the exporter did NOT mis-wire the new
  channels (repair log: same 5 fixes as the original build, none idle).
- three.js (local prod build, headless Chromium): a frame-by-frame
  blink catcher (`fix-probe/blink-driver.mjs`) caught the blink live —
  `fix-probe/qa-idle-blink.png` shows the eyes CLOSED (flat amber
  lines) at mixer loop-time 1.72 s; the control
  `fix-probe/qa-idle-open.png` shows the normal ∩-arched open eyes.
- Cost: GLB 230,640 → **240,840 B** (+10,200, almost all the finer idle
  sampling), gzip-9 64,256 B — still under the 250 KB validator bar, but
  headroom is now only **9,160 B**. Any future idle densification would
  breach the bar; the fallback lever is idle dt back to 0.25 with wider
  blink bumps.

### F3 — listening still re-rendered (pose bleed fixed)

- `preview_auri_v3.py`: new `reset_pose()` — resets every pose bone to
  rest (`matrix_basis = Identity`) and every morph to 0 before the new
  action is assigned in `set_clip()`; `clear_clip()` uses it too.
  Root cause was as QA diagnosed: `set_clip` switched actions without
  resetting bones the new action does not key, so listening inherited
  greeting's raised arm.
- Re-rendered all 14 stills from the rebuilt `.blend`. The listening
  still now shows arms at rest, head tilt, brow raised — matching the
  real clip in three.js (`fix-probe/qa-clip-listening.png`). No model
  change was needed (the clip was always correct).

### F5 — regression re-run: 114/0 green

- Static: **105 passed, 0 failed**. Live (local prod build,
  `BASE_URL=http://localhost:3101`): **9 passed, 0 failed**.
- The two QA failures (`live-premarket-shape`, `live-indices-shape`)
  did NOT reproduce: `/api/premarket` returned **200 in 8.1 s with real
  data** (NIFTY close 25935.35, VIX 14.43, chips present) and
  `/api/indices` returned **200 in 0.006 s** (cached, asOf 2026-12-08).
  The commit touches no feed code, and QA's timeouts were transient
  feed slowness from this VM — not a regression, and no environmental
  acceptance is needed this run. Flagged: `/api/premarket` is slow
  (8 s against the suite's 30 s timeout), so a re-run on a slower day
  could time out again; that would still be a feed/environment issue,
  not this change.

### F2 — body-stddev bar pinned (definition)

- The builder's 22.2 figure used the **fix8 loose-cream pixel set +
  Rec.601 luma**: pixels with R>120, G>110, B>80, (R−B)<80, (G−B)<80
  within the figure mask; luminance = 0.299R + 0.587G + 0.114B. This is
  exactly `docs/auri-lookdev/qa-phase2-fix8/analyze-fix8.py`'s cream
  mask + lum function.
- Proven, not asserted: my definition probe (`/tmp/f2-definitions.py`,
  run on QA's own `probe/qa-idle-t0.png`) reproduces **22.2 / mean
  173.0** under exactly that definition, matching the builder's
  reported 22.2 / mean 173.1. The QA strict-cream set (R>140, G>125,
  B>90, R−B<110, Rec.709) gives 16.1 on the same still and is a
  different measurement — it is NOT the bar.
- Pinned in `BUILD-REPORT.md` (pixel-measurements section + fix-round
  section) and in `fix-probe/analyze-fix.py`, which re-measures under
  this definition: **mean 171–174, stddev 22.7–23.6 across all 11 clips**
  (idle 23.2–23.3). The ≥20 bar is unambiguous from here on.

### F4/F6 (stretch, done) — tail thinned, positive arms raised

- **Tail:** `RADIUS_CTRL` thinned ~0.8× (max 0.50 → 0.40, slimmer tip);
  centreline (`SPINE_CTRL`) unchanged, so the figure span, skin weights
  and particle placement (particles sit at `radius_at + 0.03`, so they
  track the thinner tube automatically) are untouched. Blender front
  still shows a visibly slimmer taper with particles along it. Honest
  note: it is thinner and closer to the reference's wispy flame, but
  still a solid tapered tube on the same S-curve centreline — a full
  wispy-flame re-profile would be a bigger look change, not a fix-round
  job.
- **Positive:** shoulder z-rotation ±1.50 → **±2.20** at the peak key
  (±2.05 at the hold). GLB JSON, relative-rotation measurement:
  old 85.9° from rest (horizontal, as QA found), new **126.1°** — arms
  raised ~36° above horizontal in a V, as in the reference Happy pose.
  Verified in three.js mid-clip still (`fix-probe/qa-oneshot-positive.png`):
  arms up, open palms, happy eyes + smile. Skeleton/morph inventory
  unchanged (20 bones, 22 morphs, 11 clips).
- No validator changes were needed for either: the validator asserts no
  tail radius and no positive shoulder angle, and it passes 153/153
  with both changes in.

## Verification (all re-run by the fix builder, own probes)

| Check | Result |
|---|---|
| Validator re-run | **153 PASS / 0 FAIL** (`fix-probe/validator-fix.log`); GLB 240,840 B ≤ 250,000 |
| GLB JSON audit (own parse) | 11 clips, 22 morphs, 20 bones; idle blink peaks 1.0 @ 1.77 s / 4.40 s both eyes; positive shoulder 126.1° from rest (was 85.9°); 0 mis-wired weights channels, 0 orphan samplers (repair log: same 5 fixes / 8 dropped as the original build) |
| three.js load + diagnostic page (local prod build) | `Loaded auri-v3.glb — 11 clips · 22 morphs`; frame counter 10 → 33 → 58 → 80; all 11 clips switch; `?clip=thinking` shows Thinking pressed; **console errors: none; failed responses: none** (`fix-probe/probe-driver.json`) |
| Idle blink, live in three.js | `fix-probe/qa-idle-blink.png` — eyes closed at mixer loop-time 1.72 s; control `qa-idle-open.png` — eyes open (`fix-probe/blink-driver.json`) |
| Pixel bars (own probe, fix8 stage) | Fill **86.0–89.4%** all 11 clips (bar ≥85%; idle stills 85.0–85.2% at the bob low point — passes, tightest margin); pinned body stddev **22.7–23.6** (bar ≥20); clipping **0.000–0.007%**; gold particles **1,290–1,567** per still, visible; motion ON 1 s anim: mean diff 15.3, 14.94% px changed, centroid travel **13.8 px** (bar ≥4–5 px); motion OFF t0→t5: centroid travel 6.2 px (`fix-probe/pixel-analysis.json`) |
| `npm run build` | exit 0; `/auri-v3-preview` prerendered static (`fix-probe/build-fix.log` — see `/tmp/fix-npm-build.log`) |
| Regression | **114 passed, 0 failed** — 105 static + 9 live, local prod build (`fix-probe/regression-local-fix.log`) |
| Scope | Branch `auri-phase3-redesign` only; old `auri.glb` / `auri-body.glb` untouched; no links to `/auri-v3-preview` from production UI; no production deploy |

## Preview deployment (fix round)

- Deployment: `dpl_9ycXUhXZeNfTVChvTbzS3TqCxfPe` — **READY**
- Preview URL: https://indiainvest-651e2bagx-rtumma756.vercel.app
- Branch alias: https://indiainvest-git-auri-phase3-redesign-rtumma756.vercel.app
- Commit: `3134867`
- Verified after deploy: page 200, GLB 200 and exactly **240,840 B**
  (curl), Draco wasm 200.

## Skipped / not verified (stated plainly)

- **QA F6 note (duplicate particle mesh names)** — all 8 particle
  meshes are named `AuriParticleGeo.001` in the GLB (nodes are
  `AuriParticle_01..08`). This was a QA *note*, not in the assigned fix
  list, and it is harmless (validator only asserts no `Sphere` name).
  Left as-is; the exporter duplicates the shared mesh per object, so a
  rename in the build script would not necessarily propagate.
- **QA F7 note (`mixer.time` −0.01 s on the first frame)** — one-frame
  cosmetic, not in the fix list. Left as-is.
- **Live Preview in a browser from this VM** — same limitation as QA:
  headless Chromium here cannot reach external https (egress-proxy
  tunnel fails), so the Preview itself was verified by curl (page 200,
  GLB 200 at exactly 240,840 B, Draco 200) and the identical build was
  driven in-browser locally. The in-browser Preview check needs the
  parent's live browser or the user's phone.
- **Phone test** — the user's own phone test in real Safari remains the
  final proof, as always; not mine to claim.
- **Observation (not a defect):** the Blender build log shows 5
  `Error: Object '...' already in collection 'Scene Collection'`
  lines (chest disc, head, side discs, antenna tip) during scene build.
  Pre-existing — the build script's object linking, untouched by this
  fix round — and the build completes and the validator passes 153/153,
  so it is benign. Flagged here so the next builder knows it is known.

## Evidence

- `fix-probe/validator-fix.log` — validator 153/153 re-run
- `fix-probe/build-fix.log` — `npm run build` exit 0 (full log
  `/tmp/fix-npm-build.log`)
- `fix-probe/regression-local-fix.log` — 105/0 static + 9/0 live
- `fix-probe/probe-driver.json`, `probe-driver3.json` — load, frame
  samples, clip switches, `?clip=thinking`, zero console errors /
  failed responses
- `fix-probe/blink-driver.json`, `qa-idle-blink.png`, `qa-idle-open.png`
  — idle blink caught live in three.js
- `fix-probe/analyze-fix.py`, `fix-probe/pixel-analysis.json` — pixel
  measurements under the pinned definition
- `fix-probe/qa-clip-<clip>.png` (11), `qa-oneshot-<clip>.png` (5),
  `qa-idle-t0/t1/t5.png`, `qa-motion-on-t0/t1.png` — clip + motion stills
- `fix-probe/probe-driver.mjs`, `probe-driver3.mjs`, `blink-driver.mjs`
  — CDP drivers (headless Chromium via websocket CDP)
- `docs/auri-lookdev/blender-v3/previews/` — re-rendered Blender
  stills (listening fixed, positive raised, tail thinned)
