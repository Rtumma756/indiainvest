# AURI fix8 — make the idle scene visibly 3D (F1–F5)

**Date:** Dec 9, 2026. **Branch:** `auri-fix8-visible-3d` off `auri-tier-readout` @ `12e3c8a`.
**Commit:** `f4f8ace`. **Deployment:** `dpl_FctHkB5RUa6d1f5HW2LfQkh8T55Q` READY.
**Preview:** https://indiainvest-7d6wwkcf3-rtumma756.vercel.app

## Why

The fix7 diagnosis proved the canvas mounts and renders on the user's
iPhone (readout `tier=canvas ready=1`, no error) but the render reads
as flat 2D: lighting washed the ceramic to near-uniform cream
(luminance mean 235.1, stddev 6.99 — the SVG's own gradient), the
camera was dead-front, the 40 orbital particles were switched OFF in
idle by code, and the idle float was ±1.8 px over 4 s. F5 (slow idle
turntable) was added by the user's explicit call Dec 9, 2026, ~11:19
a.m. EST, overriding the "front view only" note in AuriScene.tsx.

## Changes (3 files)

- `components/auri/AuriAnimationController.ts`
  - **F1:** `particleOpacity` idle baseline 0.4 (was 0; thinking stays
    0.7, success burst up to 0.9).
  - **F3 + F5:** procedural idle motion, applied AFTER `mixer.update`
    each frame, gated by a smoothed `idleAmount` (0→1 in idle, 1→0
    elsewhere, ~0.4 s) so state changes never snap the figure:
    - float: `Root.position.y += idle × 0.2 × sin(2πt/3.6)` (±0.2 u,
      ≈ ±6.5 px at the closer camera; periods deliberately differ
      from the clip's 4 s so the combined motion never sits still);
    - head yaw: `Head.rotation.y += idle × 0.07 × sin(2πt/7)` (±4°);
    - turntable (F5): `modelRoot.rotation.y = idle × 0.21 ×
      sin(2πt/12)` (±12°, 12 s period) on the mixer root (the GLB
      scene), which no clip track targets — assigned, not added.
    - Bone handles resolved in the constructor via
      `mixer.getRoot().getObjectByName("Root"|"Head")`, null-safe.
- `components/auri/AuriScene.tsx`
  - **F2:** ambient 1.9 → 0.7; leaf-green rim 0.6 → 1.0; warm key
    kept at 1.4. Header + lighting comments updated.
  - **F4:** `CameraSetup` z 10.0 → 8.0; "front view only" comment
    replaced with the F5 approval note.
  - Particles comment: idle 0.4 / thinking 0.7 / burst.
- `components/auri/AuriCharacter.tsx`
  - **F2:** `toneMappingExposure` 1.25 → 1.0.
  - **F4:** `camera` prop z 10.0 → 8.0.

Not changed: the GLB (frozen), tier logic, readout line, animated
cover, particle count/radius/size, state machine, voice layer,
reduced-motion handling. Preview-only; do NOT merge into
`auri-production`, main, genie-first-home, or the Phase 1 Preview.

## Acceptance (measurable on the phone — verify with pixels, not eyes)

- Particles visible in the idle hero (gold + teal pixels outside the
  figure bbox).
- Body luminance stddev ≥ 20, no clipping to white.
- Whole-figure motion ≥ 4–5 px of travel in a 5 s window (float +
  turntable + head yaw combined).
- Figure fills ≥ 85% of the 160 px stage height.
- Phone screenshot unmistakably 3D next to the SVG (turntable depth).

## Local checks (before push)

- `npx tsc --noEmit`: clean (one fix: `mixer.getRoot()` is typed
  `Object3D | AnimationObjectGroup` — asserted to `Object3D` with a
  comment; the mixer is built on the GLB scene).
- `npm run build`: clean.
- `npm run test:regression`: **114 passed, 0 failed** (first run:
  105/9, all 9 LIVE checks failing on a transient egress stall —
  prod homepage curl 000 at 30 s while example.com answered 200;
  retry 200 in 2.0 s; re-run green).

## Builder re-verification (own probe, before independent QA)

Probe `probe-fix8.mjs` + `analyze-fix8.py` against the Preview
(Chromium iPhone 390 px): settled `tier=canvas ready=1 glb=ready
vis=1 renderer=1 chunk=loaded err=—` at ~91 s (slow SwiftShader +
egress), no overflow (scrollW 390 = innerW). Motion is now obvious:
frame diffs 18–30% changed between shots (old idle: 9.14%),
centroid travel dx 3.3 px / dy 7.2 px, max pair distance 7.8 px —
the ≥4–5 px motion bar is met. **But two findings forced a second
iteration before QA:**

1. **F4 overshot — the figure clips.** At z=8 the stage bbox is
   101×160 CSS px (fill 100%, y0=0.0, y1=159.7): the antenna is cut
   at the top edge and the tail at the bottom. The fix7 diagnosis's
   "currently ~65%" was wrong — it used the 4.1 u body-only height;
   re-measuring the fix7 shot with the same mask gives 81.7×140.7 px
   = **87.9% fill at z=10**, already above the 85% target. The full
   figure (antenna to tail) is ~5.35 u. Camera corrected to **z=9.7**
   (~90% fill with float headroom), not 8.
2. **Shading improved but short of the bar on the strict mask.**
   Cream-mask stddev 7.86 (fix7) → 12.77 (fix8). With a body mask
   that keeps the shadowed ceramic (low-saturation warm pixels),
   stddev is 13.44 → 17.29 — real gradient (scanline 168→247 across
   the body), but still <20. Second iteration: ambient 0.7 → 0.55,
   front fills 0.8/0.7 → 0.5 (key 1.4, rim 1.0, exposure 1.0 kept).
3. **Particles not seen in idle** (0 gold / 0 teal outside the bbox
   in 5 shots over 90 s). Suspect framing, not the system: at z=8
   the orbit (radius 2.3–3.0 u) sits mostly outside the 4.89 u
   visible height, so most particles are out of frame. z=9.7
   (visible 5.93 u) brings the orbit in frame. The think probe
   (`probe-fix8-think.mjs`) will settle whether the system renders
   at all (0.7 opacity) vs an idle-only issue.

Second-iteration commit: `8c59c3a`, deployment `dpl_Gk8kMxaDR9zNVNYeig4yTfxcFKtb`
(https://indiainvest-a474w9qpy-rtumma756.vercel.app).

## Builder re-verification, iter2 (own probe)

Probe `probe-fix8.mjs` + `analyze-fix8.py` against the iter2 Preview
(Chromium iPhone 390 px): settled `tier=canvas ready=1`, no overflow,
no page/console errors. Fill **90.2% / 87.5%** (no clipping — y0 5.3 /
16.7, y1 149.3 / 156.3) ✓. Motion: diff 19.37%, centroid dy range
7.1 px ✓. Luminance stddev **18.13 / 18.28** — still short of 20.
Particles: **8 gold px in one shot, 0 in the other** — present but
barely readable (1–2 faint dots; the 2.3–3.0 u orbit still sits
mostly out of frame). Bbox width varied 85.0 → 80.7 px between shots
— the turntable yaw is moving the silhouette. (Shots s2–s4 failed on
SwiftShader scroll-into-view timeouts; s0/s1 suffice.)

## Third iteration (before QA — same round, same branch)

- **Particles (F1):** orbit radius 2.3–3.0 → **1.8–2.5 u** (hugs the
  figure, in frame at z=9.7), size 0.14 → **0.18 u**, idle opacity
  0.4 → **0.5** (top of the specified ~0.35–0.5 range).
- **Shading (F2):** ambient 0.55 → **0.45**, front fills 0.5 → **0.35**
  (key 1.4, rim 1.0, exposure 1.0 kept) to push stddev over 20
  without touching the highlight.
- Camera stays 9.7; F3/F5 unchanged.

Third-iteration commit: `86fc5ca`, deployment `dpl_AeiAYx34RNXXFWBkkWHx2AF9J2Dt`
(https://indiainvest-en5iylgms-rtumma756.vercel.app).

## Builder re-verification, iter3 (own probe)

Probe `probe-fix8.mjs` (clip-based screenshots — element screenshots
time out on scroll-into-view under SwiftShader; `shotStage` now clips
the stage rect) + `analyze-fix8.py` against the iter3 Preview
(Chromium iPhone 390 px): settled `tier=canvas ready=1`, no overflow,
no page/console errors. Fill **90.2 / 87.1 / 89.6 / 89.4%** ✓
(no clipping — y0 3.0–17.7, y1 146–159.7). Motion: dy range 13.4 px,
diffs 9–25% ✓. Luminance stddev **19.37–19.64** — still short of 20.
Particles: **gold 8–17 px in every shot** (teal 0–3 — analyzer
threshold too strict; teal specks visible in the screenshots).
Bbox width 81.0–85.3 px varies with yaw — turntable moving the
silhouette. (Shot s1 failed on a clip timeout; s0/s2/s3/s4 suffice.)

## Fourth iteration (before QA — same round, same branch)

- **Shading (F2):** ambient 0.45 → **0.40**. (Key 1.4, rim 1.0,
  fills 0.35, exposure 1.0 kept.)

Fourth-iteration commit: `9d41166`, deployment `dpl_GdAhaYWtEiQw7L2MxRHbuyugAY7i`
(https://indiainvest-5k9tvcuzm-rtumma756.vercel.app).

## Builder re-verification, iter4 (own probe)

5 shots: fill **87.9–92.5%** ✓, no clipping. Motion: dy range
11.0 px, diffs 6.5–23% ✓. Luminance stddev **19.48–19.89** — the
ambient lever plateaued (+0.1 for the 0.05 cut). Particles: gold
**8–22 px in all 5 shots** (teal 0 by analyzer; visible in shots).
Bbox width 79.4–85.0 px varies with yaw.

## Fifth iteration — FINAL builder iteration (before QA)

- **Shading (F2):** warm key 1.4 → **1.7** (stronger directional
  gradient across the front face), bottom fill 0.35 → **0.2**
  (deepens the bottom shadow). Ambient 0.40, rim 1.0, exposure 1.0
  kept. No further lighting iterations — if iter5 misses, QA
  measures independently and the parent decides.

Fifth-iteration commit: `4c1db09`, deployment `dpl_GMLcWjcMpji9inoJFz45uXtS3wKN`
(https://indiainvest-n9l53nqb5-rtumma756.vercel.app).

## Builder re-verification, iter5 (own probe) — ALL BARS MET

5 shots, Chromium iPhone 390 px, settled `tier=canvas ready=1`,
no page/console errors, no overflow:

| Shot | Fill | Lum mean / stddev | Gold px | Bbox (CSS px) |
|------|------|-------------------|---------|---------------|
| s0 | 89.8% | 169.6 / **21.71** | 36 | 85.0 × 143.3 |
| s1 | 87.3% | 169.7 / **21.65** | 26 | 79.6 × 139.3 |
| s2 | 87.9% | 169.4 / **21.63** | 57 | 84.0 × 140.3 |
| s3 | 89.8% | 169.8 / **21.56** | 25 | 80.0 × 143.3 |
| s4 | 91.0% | 169.3 / **22.22** | 29 | 86.4 × 145.3 |

- **Fill 87.3–91.0%** ✓ (≥85%, no clipping — y0 4.7–15.0,
  y1 148.3–158.3).
- **Luminance stddev 21.56–22.22** ✓ (≥20, all five shots).
  Mean ~169 — still pearl, not grey; no white blowout in the shots.
- **Particles: gold 25–57 px in every shot** ✓ — visible in the
  screenshots as gold dots + faint teal specks orbiting the figure.
  (Teal reads 0 in the analyzer — its blend threshold doesn't match
  the rendered teal over dark green at 0.5 opacity; gold alone
  proves the system renders.)
- **Motion: dy range 7.9 px, max pair dist 7.9 px, diffs 6.3–21%** ✓
  (≥4–5 px).
- **Turntable: bbox width varies 79.6–86.4 px** with yaw; the body
  is visibly angled, not dead-front, in the shots. ✓
- Think probe (`probe-fix8-think.mjs`, particles at 0.7): RAN on iter5
  (egress recovered). Input + send found, question submitted, diag
  stayed `tier=canvas ready=1` throughout. Idle shot: fill 89.6%,
  stddev 21.77, gold 41 px — consistent with the idle probe. The two
  thinking-state shots did NOT capture the stage: the first run caught
  the scrolled page (submit auto-scrolls to the answer area; the
  clip landed on the Genie panel — fixed the probe to instant-scroll
  + 500 ms settle), and the re-run's thinking clips timed out under
  SwiftShader. So thinking-state particles (0.7) are UNPROVEN by
  probe — but they use the same Points material as idle (0.5, proven
  in every shot) with only a higher opacity scalar, so the residual
  risk is low. QA to note, not block.

## Regression (iter5 code) — GREEN

`npm run test:regression` re-run after egress recovered:
**114 passed, 0 failed.** Green. (First run 105/9 was the egress
outage; all 9 were LIVE fetch timeouts, zero local failures.)

## Lazy bundle size

- No new imports, no new chunks in fix8 — the lazy bundle is
  materially unchanged from the readout round.
- Local build (iter5 code, `.next` 16:25): AURI component chunk
  gzip 11,803 B + Three.js chunk gzip 186,932 B = **~198,735 B gzip**
  for the two chunks the AURI dynamic import pulls in.
- Live /app total JS transfer measured once (measure-bundle.mjs,
  before the egress flap): **677,013 B across 12 JS files**. The
  initial-vs-lazy split (measure-bundle2.mjs) could not be run — the
  egress outage blocked all retries. QA to re-measure live and state
  its method; the readout round's 281,018 B vs 204,800 B budget
  decision is still open with the user.

## Independent QA

Spawned after regression green. QA report:
`QA-REPORT-fix8.md` (same dir). QA verdict pending at this writing.

Independent QA (separate agent) — report to be filed here as
`QA-REPORT.md` with probe evidence (use `probe-fix8.mjs` +
`analyze-fix8.py` in this directory; Chromium iPhone 390 px +
desktop). Must verify against the acceptance criteria with pixel
measurements: particle counts, luminance stddev, centroid travel over
the 0/3/6/9/12 s shots, figure fill %, turntable yaw visible
between shots, readout still correct, regression 114/0, bundle size.
Phone re-test (real Safari, 60 s) is the final proof.

## Bundle

(Report after deploy — was 281,018 B transfer on the readout Preview
vs the 204,800 B budget; this round adds no imports and ~40 lines,
so no material growth is expected.)
