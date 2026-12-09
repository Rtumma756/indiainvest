# AURI — Rig Notes (Phase 2 Blender rig)

Deliverable: the rigged, animated AURI character GLB, built in Blender 4.5.3 LTS
(`~/.local/blender/blender-4.5.3-linux-x64/blender`, headless). Source of truth
is the design doc `AURI-PHASE2-DESIGN.md` §5; this note records how the rig was
built, what is in it, and how the implementation agent drives it.

## Files

| File | Size | Notes |
|---|---|---|
| `public/auri/auri.glb` | 145,524 B (142.1 KiB), gzip-9 55,591 B | Deliverable. Draco-compressed, quantised positions, no UVs/textures. Target ≤150 KB — met. |
| `docs/auri-lookdev/blender/auri-character.blend` | 1,752,980 B | Source. Opens at rest pose (NLA disabled on save). |
| `docs/auri-lookdev/blender/auri-character-raw.glb` | 347,172 B | Uncompressed export, for inspection only. |
| `docs/auri-lookdev/blender/build_auri_character.py` | — | Build script (re-runnable). |
| `docs/auri-lookdev/blender/validate_auri_character.py` | — | 67-check validator; all green on this GLB. |
| `docs/auri-lookdev/blender/preview_auri_character.py` | — | Cycles preview renderer. |
| `docs/auri-lookdev/blender/previews/` | 10 PNGs | Front, side, one still per clip, mouth-open close-up. |
| `public/auri/auri-body.glb` | 34,140 B | Phase 1 frozen body — **never overwritten**. |

## How it was built

- **New head/face sculpt.** The Phase 0 body is a single 1,062-vert tube with no
  face topology (eyes were procedural in `components/AuriModel.ts`). A tube
  cannot blink or open a mouth, so the head is new: a UV-sphere ellipsoid
  (40×28 segments) with real face topology, 14 shape keys, capsule eyes,
  a dark mouth-interior ellipsoid (hidden until a mouth morph opens), an
  antenna tendril with a gold tip node, and 8 gold head circuits.
- **Body reused.** The Phase 0 body tube is re-skinned to the spine/tail bone
  chain; its 7 body circuits are kept. All geometry is smooth-shaded and
  outward-wound (verified; inward winding would hide the embedded eye
  capsules under three.js `FrontSide`).
- **Colours — sRGB hex → linear.** Blender material sockets store *linear*
  values and the glTF exporter writes `baseColorFactor` as linear. The
  design-lock hex colours are converted in the build script
  (`_hex_linear`): pearl `#F3EDDF`, amber `#EAB254`, gold `#C49A3F`,
  aura `#FFB03C`. Passing the sRGB numbers straight through rendered the
  eyes as pale `#F6DA9B` in three.js; after the fix they read back exactly
  `#EAB254`. Same fix applied to the preview stage navy (`#111B2C` →
  linear 0.0052, 0.0095, 0.0240).

## Skeleton (6 bones, no neck, no limbs)

`Root` → `SpineBase` → `SpineMid` → `Head`, plus `TailA` → `TailB`
(`TailA` is a child of `SpineBase`). Rest positions, design space, y-up,
+z front: Root (0,0,0), SpineBase (0,−0.35,0), SpineMid (0,0.45,0),
Head (0,1.55,0), TailA (0.55,−0.85,0.08), TailB (1.2,−1.35,0.25).
Head and body float with no conventional neck, per the design lock.
The figure's host framing offset `group.position.x = −0.5` is **not** baked
into the GLB — the app applies it, as in Phase 1.

Skinning: head + antenna + eyes + circuits are weighted to `Head`; body and
body circuits are weighted across `Root`/`SpineBase`/`SpineMid`/`TailA`/
`TailB`. No vertex is assigned to a `neutral_bone` (validated on the raw GLB).

## Morph targets (14, all on `AuriHead`)

`blink_L`, `blink_R`, `smile`, `frown`, `brow_raise`, `brow_lower`,
`mouth_open`, and visemes `AA`, `EE`, `IH`, `OO`, `UU`, `MBP`, `FV`.
All are real displacements (validated), ranges 0–1. Blinks are
**controller-driven** — never baked into clips.

Lookdev observation: the blink morph moves the lid down and slightly
forward, but the eye capsules protrude, so in a still the blink reads as a
heavy-lidded narrowing rather than a full closure. Morph values are correct
per spec; not redesigned — if a fuller close is wanted, deepen the blink
falloff in the build script.

## Animation clips (8)

| Clip | Duration | Loop | Notes |
|---|---|---|---|
| `idle` | 4.0 s | loop | Gentle bob ±0.07, whole-cycle |
| `listening` | 3.0 s | loop | Head tilt ~0.17 rad |
| `thinking` | 3.0 s | loop | Head tilt ~0.14 rad |
| `speaking` | 2.0 s | loop | Bob ~2.0 Hz (see deviation) |
| `explaining` | 3.0 s | loop | |
| `success` | 1.2 s | one-shot | Smile peaks at 1.0 |
| `warning` | 1.5 s | one-shot | `brow_lower` 0.5, `frown` 0.4 |
| `sleeping` | 6.0 s | loop | Eyes closed via `blink_L`/`blink_R` = 1.0 morph, not bone pose |

Blend with `THREE.AnimationMixer` `crossFadeTo`, 250–400 ms (300 ms default).
Clip names are the contract — do not rename. Each clip is one slotted action
shared by the armature (OBJECT slot) and the head shape keys (KEY slot), so
bone and morph channels are merged in a single animation; interpolation is
CUBICSPLINE, force-sampling off (sparse keys).

## Deviations from the design doc

1. **Speaking bob 2.2 Hz → 2.0 Hz.** 2.2 Hz is 4.4 cycles in a 2.0 s loop, so
   the clip did not loop cleanly. 2.0 Hz (4 whole cycles) plus a 1.0 Hz sway
   loops exactly; visually indistinguishable.
2. **Eye material via Light Path trick.** A plain Emission node does not
   trigger the exporter's unlit detection. The eye uses a Mix Shader
   (`Is Camera Ray` between Transparent and Emission) so it exports as real
   `KHR_materials_unlit` with amber `baseColorFactor`. Verified in three.js:
   the eye material loads as `MeshBasicMaterial`.
3. **Head 40×28 segments** (was 48×32 in the first build) to bring the Draco
   GLB under the 150 KB target. Morph falloffs adapt automatically.
4. **Thinking-clip emissive stays controller-driven.** The Blender glTF
   exporter cannot animate material emissive into glTF, so circuit
   brightening in `thinking` remains the app's `circuitProgress` 0→1 over
   ~1.6 s, as in Phase 1 — not a clip.

## Driving it (implementation agent)

- Load with `GLTFLoader` + `DRACOLoader` (Draco decoder path as in the
  Phase 1 app). **Do not use the Phase 0 minimal reader** — it is only for
  the quantised Phase 0 body; this GLB uses Draco, decoded to float by
  `DRACOLoader`.
- After load, set `toneMapped = false` on the eye material
  (`AuriEye_L`/`AuriEye_R`, `MeshBasicMaterial`, amber `#EAB254`) — Phase 1
  D1: otherwise tone mapping dulls the amber.
- Bones: `Root`, `SpineBase`, `SpineMid`, `Head`, `TailA`, `TailB`
  (skinned mesh `AuriArmature`).
- Morphs (on `AuriHead`): the 14 names above, 0–1. Drive blinks and visemes
  from the controller; the `sleeping` clip sets `blink_L`/`blink_R` = 1.0.
- Clips: the 8 names above; cross-fade 300 ms default.
- The leaf-green rim light (`#A9D6B5`) is stage-owned, not baked. Dot-nodes
  and orbital teal particles (`#79D6CC`) stay procedural in the app scene —
  they are **not** in the GLB.

## Validation

- `validate_auri_character.py`: **67 PASS, 0 FAIL** on this GLB (sizes,
  unlit eye material, exactly 8 clips with durations, merged bone+morph
  channels, CUBICSPLINE, exactly the 6 skin joints, 14 morphs with exact
  names and real displacements, outward winding, no `neutral_bone`
  vertices, live animation values per clip).
- three.js check (real consumer, headless Chromium, GLTFLoader +
  DRACOLoader): GLB loads; all 24 meshes, 6 joints, 14 morphs, 8 clips
  present with correct durations; eye material is `MeshBasicMaterial`,
  colour `#EAB254`; figure world bbox x[−0.97,2.02] y[−2.67,2.51]
  z[−0.96,0.97]; idle/sleeping/mouth-open screenshots verified
  (see `docs/auri-lookdev/blender/previews/` for the Blender stills).
- Known Blender quirk, **not a GLB defect**: Blender 4.5.3's glTF importer
  reconstructs this armature wrong (imported pose bones land ~2 units too
  high, plus a stray `Icosphere`). The GLB's node TRS and
  inverse-bind-matrices are verified correct; previews render from the
  `.blend` (authoritative rig) and GLB correctness is established by the
  JSON-level validator plus the three.js render. Do not "fix" the GLB based
  on the Blender re-import pose.
- Mesh totals: 4,868 verts, 9,304 tris, 24 meshes.
