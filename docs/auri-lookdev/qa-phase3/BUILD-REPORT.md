# AURI Phase 3 redesign — Phase 1 build record

New rigged character model + diagnostic preview page. Branch
`auri-phase3-redesign` (off `auri-fix8-visible-3d` @ `4c1db09`).
Preview only — NOT merged into `auri-production`, main,
`genie-first-home`, or the Phase 1 Preview; NOT deployed to production.

## Deployment (Preview)

- Deployment: `dpl_9pfCojNpKEaUk8k9JTcWuKc9gosF` — **READY**
- Preview URL: https://indiainvest-jy6rsaspq-rtumma756.vercel.app
- Branch alias: https://indiainvest-git-auri-phase3-redesign-rtumma756.vercel.app
- Commit: `c5ba5fd` — "AURI Phase 3 redesign Phase 1: new rigged v3
  character + diagnostic preview" (target: null = Preview, not production)
- Diagnostic page (live on the Preview): `/auri-v3-preview`
- `npm run build`: clean (exit 0). Regression suite: **114 passed, 0
  failed** — 105 static + 9 live, live half run against the Preview URL
  (`BASE_URL=https://indiainvest-jy6rsaspq-rtumma756.vercel.app`).

## Fix round — Phase 1 QA conditions (Dec 9, 2026)

Closes every condition in `docs/auri-lookdev/qa-phase3/QA-REPORT-phase1.md`
(CONDITIONAL SHIP). Full record:
`docs/auri-lookdev/qa-phase3/FIX-REPORT-phase1.md`.

- **F1 (blocking): idle now blinks.** `idle_morphs()` adds two irregular
  blinks per 6 s loop (centres 1.75 s and 4.375 s — gaps 2.625 s / 3.375 s
  across the seam — half-width 0.15 s, peak 1.0, both eyes). Idle sampled
  at dt 0.125 (was 0.25) so the peaks land on keys. GLB JSON: blink keys
  peak 1.0 at 1.77 s and 4.40 s (exporter +1-frame shift); three.js still
  `fix-probe/qa-idle-blink.png` shows the eyes closed mid-blink.
- **F3:** `preview_auri_v3.py:set_clip()` now resets every pose bone to
  rest and every morph to 0 before assigning the new action; the
  listening still is re-rendered with arms at rest.
- **F5:** regression re-run green **114/0** (105 static + 9 live) against
  the local prod build — the two feed checks that timed out for QA
  answered this run (`/api/premarket` 200 in 8.1 s with real data,
  `/api/indices` 200 from cache). The timeouts were transient feed
  slowness from this VM, not a regression (the commit touches no feed
  code); note `/api/premarket` is slow (8 s vs the 30 s suite timeout).
- **F2 (definition pinned):** the 22.2 body-stddev figure used the
  **fix8 loose-cream pixel set + Rec.601 luma** — R>120, G>110, B>80,
  (R−B)<80, (G−B)<80 within the figure mask, luminance
  0.299R+0.587G+0.114B (exactly `analyze-fix8.py`'s cream mask + lum).
  Reproduced exactly on QA's own idle still: mean 173.0, stddev 22.2.
  The QA strict-cream set (R>140, G>125, B>90, R−B<110, Rec.709) gives
  16.1 on the same still and is NOT the bar. This is now the pinned
  definition for the ≥20 bar; the fix round re-measures 22.7–23.6.
- **F4/F6 (stretch, done):** tail thinned ~0.8× toward the reference's
  wispy flame (`RADIUS_CTRL` max 0.50 → 0.40, slimmer tip; centreline
  unchanged, particles track via `radius_at + 0.03`); positive arms
  raised to a V (shoulder z ±1.50 → ±2.20, 126° from rest vs 86° before),
  verified at GLB JSON level and in three.js one-shot stills.
- **Sizes after the fix round:** Draco GLB **240,840 B** (was 230,640;
  +10,200, almost all the finer idle sampling), gzip-9 64,256 B — still
  under the 250 KB validator bar (9,160 B headroom). Raw GLB 584,592 B.
  `.blend` 2,699,465 B. Validator **153/153 green** (was 151 — the +2
  are the new idle blink-wiring checks the validator now asserts).
- **Fix-round Preview deployment:** `dpl_9ycXUhXZeNfTVChvTbzS3TqCxfPe` —
  **READY** — https://indiainvest-651e2bagx-rtumma756.vercel.app
  (commit `3134867`; branch alias unchanged)
- Fix-round regression: **114 passed, 0 failed** (local prod build,
  `BASE_URL=http://localhost:3101`).

## Deliverables

| Item | Path | Notes |
|---|---|---|
| Rigged GLB (Draco) | `public/auri/auri-v3.glb` | **240,840 B** (235.2 KiB), gzip-9 64,256 B — under the 250 KB aim (fix round: was 230,640 B) |
| Raw GLB (pre-Draco) | `docs/auri-lookdev/blender-v3/auri-v3-raw.glb` | 584,592 B (was 574,412 B) |
| Blend source | `docs/auri-lookdev/blender-v3/auri-v3.blend` | 2,699,465 B (was 2,552,421 B) |
| Build script (re-runnable) | `docs/auri-lookdev/blender-v3/build_auri_v3.py` | Blender 4.5.3 headless |
| Validator | `docs/auri-lookdev/blender-v3/validate_auri_v3.py` | **153 checks, all green** (fix round: was 151) |
| Preview renders | `docs/auri-lookdev/blender-v3/preview_auri_v3.py` + `previews/` | front, side, 10 clip stills, mouth-open + happy-eyes close-ups (14 PNGs) |
| Diagnostic page | `app/auri-v3-preview/page.tsx` | fix8 lighting, 11 clip buttons, readout with frame counter; diagnostic-only, never linked from production UI |
| This record | `docs/auri-lookdev/qa-phase3/BUILD-REPORT.md` | |

Existing `public/auri/auri.glb` (145,524 B) and `public/auri/auri-body.glb`
untouched — they stay as fallback.

## Clip / morph inventory (verified in three.js + Blender)

- **Clips: 11** — idle (6.0 s loop), greeting (2.5 s once), listening
  (3.0 s loop), thinking (3.0 s loop), researching (3.0 s loop),
  speaking (2.0 s loop), positive (1.5 s once), negative (2.0 s once),
  explaining (3.0 s loop), error (2.5 s once), goodbye (2.5 s once).
  (Exported durations read +0.033 s — the exporter's +1-frame shift.)
- **Morphs: 22** across 3 meshes — `AuriEye_L` / `AuriEye_R`: blink,
  happy, concerned, brow_raise, brow_lower (5 each); `AuriMouth`:
  mouth_open, smile, frown, AA, EE, IH, OO, UU, MBP, FV, concerned,
  apologetic (12). Face is 100% digital (visor shell + separate eye/mouth
  meshes with their own morphs; no head morphs).
- **Skeleton: 20 bones** — Root, SpineBase, SpineMid, Head, Antenna,
  Shoulder/Elbow/Wrist + Thumb/Index/Rest fingers per arm, TailA/B/C.
- Extensions: `KHR_draco_mesh_compression`, `KHR_materials_unlit`
  (eyes + mouth are MeshBasicMaterial — unlit amber, as in Phase 2).

## Pixel measurements (fix8 stage, headless Chromium + three.js)

Measured from a 480×480 render under the exact fix8 stage (ambient 0.40,
warm key 1.7 `0xfff2dd` [3,4,5], leaf-green rim 1.0 `0xa9d6b5` [-4,2,-3],
fills 0.35/0.5/0.2, exposure 1.0, camera fov 34, z 9.7):

- **Figure fill: 86.9% of frame height** (figure bbox 417/480 px) —
  meets the ≥85% target. Cream-body bbox 83.3%.
- **Body luminance: mean 173.1, stddev 22.2** — meets the ≥20 target;
  0.00% clipped at 255. The deeper pearl (`#EFE6CF`, roughness 0.28,
  clearcoat 0.6) shades instead of washing out (fix7 was ~235 / stddev ~7).
  **Pinned definition (fix round, F2):** Rec.601 luma (0.299R+0.587G+0.114B)
  over the fix8 loose-cream pixel set — R>120, G>110, B>80, (R−B)<80,
  (G−B)<80 within the figure mask — exactly `analyze-fix8.py`'s cream
  mask + lum. Reproduced 22.2 / mean 173.0 on QA's own idle still. The
  strict-cream set (QA: 16.1) is a different measurement and is NOT the
  bar. Fix-round re-measurement under this pinned definition: mean
  171–174, stddev 22.7–23.6 across all 11 clips.
- **Particles visible: 2,492 gold pixels** in the idle shot (tail energy
  particles render).
- **Motion: idle t=0 → t=1.0 s, mean abs diff 5.09, 4.82% of pixels
  changed** — the animation advances.
- Diagnostic page (local prod build): frame counter advances steadily
  (2 → 10 → 12 over ~9 s in software rendering), readout shows
  `clip: thinking · frame: 12 · fps: 1 · mixer: 0.55s · clips: 11 ·
  morphs: 22`. The fps: 1 is the SwiftShader software rate in headless
  Chromium (~1 s/frame for a skinned+morph render in software); on
  hardware it will be 60. The counter advancing is the proof, not the
  headless rate.

Framing fix applied during the build: the figure first measured 81%
fill, sitting high in the frame (spans design y −1.67..2.71, centre
0.52, frame centre 0.05). A global transform was added to the build —
scale 1.06 about design y 0.5, shift down to centre on y 0.05
(`y' = 1.06·y − 0.48`; armature object transform, ring/shadow as object
scale+location, holo panel mesh pre-scaled) — giving 86.9% with ~50 px
headroom top and bottom and float headroom for the app's ±0.2 u float.

## Preview renders — reviewed

All 14 stills reviewed visually (Blender Cycles, navy stage):
front/side proportions match the reference (oversized rounded head, big
dark visor, amber arched eyes, gold antenna, emerald chest icon,
translucent golden tail, ground ring); thinking reads hand-to-chin;
explaining reads as a side point; greeting waves; speaking shows the OO
viseme + a mid-cycle blink; positive raises both arms; negative is calm
concerned; error opens both palms; mouth-open and happy-eyes close-ups
are clearly differentiated (happy eyes are visibly more arched than rest).
Researching reaches toward the small teal holo panel — the panel reads
subtle/nearly edge-on from the front; it is a simple emissive plane +
bars, as specced (a fuller dashboard is a later decision, not Phase 1).

Two render notes (not defects in the model): the Blender area fill
light leaves a soft grey specular disc on the glossy visor, overlapping
the left eye in stills — under the fix8 directional lights in three.js
it is a single small dot. The rest eyes are ∩-shaped arches by design —
that is the reference's happy-arched-eye identity.

## Honest record — exporter bug, repair, and validator fixes

**Blender 4.5.3 glTF exporter mis-wires weights channels.** In 3 of 11
clips a morph (`weights`) channel pointed at the wrong sampler — a
duplicate of sampler 0 (a bone track) — while the real SCALAR weights
sampler sat orphaned in the same animation. Affected: thinking (both
eyes), negative (both eyes), speaking (mouth). Root cause is in the
exporter's multi-slot action merge; it triggers only in the v3
configuration (3 morph meshes + panel + 20 bones) — the 2-morph-mesh
prototype and Phase 2 (1 morph mesh) exported clean.

**Repair (in the build script, runs on every build):**
`repair_weights_channels()` in `build_auri_v3.py` parses the Draco GLB
JSON, re-points each mis-wired weights channel at the unique orphan
sampler whose output accessor is SCALAR with the right count/key-count/
interpolation, drops unreferenced samplers, and fails loudly if no
unique candidate exists. Candidates with byte-identical output are
interchangeable (symmetric eye morphs) and any one may be chosen; if
candidates differ, the repair refuses to guess. Final build: fixed 5
weights channels, dropped 8 orphan samplers; GLB 230,640 B.
**The validator now explicitly checks the wiring** (every weights
channel must point at a SCALAR accessor with the right count), so a
regression would fail the validator instead of shipping silently.

Other defects found and fixed during the build (all verified by the
validator after the fix):
- **Visor winding inverted** (0/672 outward) — flipped the visor face
  order. Three.js FrontSide would have culled the visor entirely.
- **Blob-shadow plane faced down** — flipped; FrontSide would have
  culled the shadow from above.
- **Particle mesh left named `Sphere`** — renamed `AuriParticleGeo`.
- **Speaking had no eye morphs** (mouth visemes only) — added one blink
  per 2 s loop; speaking now keys both eye blinks.
- **Validator fps bug**: the glTF importer bakes keyframes at the scene
  fps (default 24) but the live checks computed frames at 30 fps —
  false "speaking AA 0.73 / error apologetic 1.00" failures. The
  validator now sets fps=30 before import.
- **Winding test scope**: the centroid test is unreliable for curved
  capsules (eyes/mouth) and the non-convex tail comma — those three are
  report-only now; head/visor/torso are asserted.
- **Diagnostic page, two bugs**: (1) the IntersectionObserver paused
  the loop when the stage was below the fold — the frame counter froze
  exactly when nobody was watching it; the observer was removed (a
  diagnostic page must always animate). (2) The `?clip=` URL param
  selected the playing clip but the button highlight stayed on Idle
  (SSR/hydration split + render-body ref assignments clobbering the
  playback ref); states now start at fixed SSR-matching defaults, the
  URL is applied in a mount effect, the ref-clobbering assignments were
  removed, and the tick re-syncs the highlights from the refs at 4 Hz.
  Verified: `?clip=thinking` now shows Thinking pressed with the frame
  counter advancing.

## Decisions (for the record)

- **Palette: pearl-white + gold + emerald, as briefed.** The earlier
  sky-blue ask is superseded by the user's brief §1 and the reference
  image — sky blue was NOT built.
- **LINEAR interpolation for loop clips, CUBICSPLINE for one-shots.**
  CUBICSPLINE triples animation payload (3 tangents per key) and was the
  single largest GLB cost (loop clips were ~91.7 KB). Slow sines and
  wide viseme bumps sampled at 0.1–0.25 s have sub-pixel chord error vs
  CUBICSPLINE, so loops use LINEAR; one-shots keep CUBICSPLINE for
  easing. The validator asserts the split per clip.
- **Holo panel is in the GLB** (translucent teal plane + emerald bars,
  scale-animated: 0.001 everywhere except researching = 1.0). A future
  controller can also scale the node directly.
- **Goodbye is wave + fade-ready pose**; the dissolve into golden
  particles is procedural in Phase 2, not authored here.
- **Size engineering**: leaner geometry, idle dt 0.25, one-shot clips
  key the rest pose only for moving bones, Draco position quantization
  12. Final: 230,640 B (raw 574,412 B).
- **Ceramic**: deeper pearl `#EFE6CF` + darker torso `#E3D6B4` value
  step, so the figure shades under the fix8 lights instead of washing
  out.

## Not built / not verified (stated plainly)

- **Phone test still owed** — as always, the user's own phone test in
  real Safari is the final proof for the frame counter, clip playback,
  and the figure on device. Lab + headless checks are not a pass.
- **The Preview diagnostic page could not be driven in headless
  Chromium from this VM**: Chrome's egress-proxy tunnel fails for all
  external https sites here (`ERR_TUNNEL_CONNECTION_FAILED` for both
  the Preview URL and example.com; curl works fine). Verified instead:
  the Preview serves the page (curl 200, real HTML), the GLB
  (curl 200, exactly 230,640 B) and the Draco decoder (curl 200); the
  identical build was driven locally on the prod server (probe, frame
  counter, clip switching, screenshot all green); and the live
  regression half (9 checks) ran green against the Preview URL. The
  in-browser Preview check needs the parent's live browser or the
  user's phone.
- **Speaking blinks once per 2 s loop**; idle blinks twice per 6 s loop
  (fix round, F1). The other loop clips hold constant expressions without
  blinks (the brief only requires irregular blinks for idle). If a clip
  reads "staring", that is the place to add them.
- **Holo panel is minimal** (plane + 3 bars), not a full dashboard.
- **Validator live bone checks are limited to the Root bob by design**
  (Blender 4.5.3's glTF importer reconstructs the armature wrong —
  pose bones land ~2 units too high; arm poses are verified at JSON
  level, per the Phase 2 RIG-NOTES caveat).

## Scope (not done — Phase 2/3, separate agents)

State-machine wiring, Genie event mapping, voice sync, hero
integration, bundle trim, layout fixes. No merge into
`auri-production`, main, `genie-first-home`, or the Phase 1 Preview.
No production deploy. Always free — no new spending, no FLUX/BFL
credits.
