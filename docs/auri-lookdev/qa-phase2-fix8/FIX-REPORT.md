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

Third-iteration commit: (see git log). Deployment: (filled after push).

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
