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

## QA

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
