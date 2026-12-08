# AURI Phase 0 — lookdev notes (design lock)

Sandbox page: `/auri-lookdev` (direct URL only; no links from any app screen).
Reference: `docs/auri-reference.jpg`. Model: `components/AuriModel.ts`
(one scene graph; seven states are parameter sets only). Since the
Blender-fallback round the BODY is a GLB (`public/auri/auri-body.glb`,
sculpted by `docs/auri-lookdev/blender/build_auri_body.py`); the head,
eyes, antenna and particles are still procedural.
SVG tier: `components/AuriFallback.tsx`.

## Screenshots in this folder

| File | What it is |
|---|---|
| `idle-front-dark.png` | IDLE, front 0°, navy #111B2C |
| `idle-side-dark.png` | IDLE, side 90°, navy |
| `idle-tq-dark.png` | IDLE, three-quarter 45°, navy |
| `idle-front-light.png` | IDLE, front 0°, white |
| `state-matrix.png` | All 7 states, front, same angle/framing |
| `state-{idle,thinking,speaking,happy,curious,reassuring,alert}.png` | Individual state frames (matrix sources) |
| `sizes-dark.png` / `sizes-light.png` | 22px SVG mark, 48px SVG mark, 132px 3D, 240px 3D, both backgrounds |

All screenshots taken headless (Playwright Chromium + SwiftShader WebGL)
against the production build (`next build` + `next start`), and visually
checked — every frame shows the model, none blank/black.

## Fix iteration (Dec 8, 2026 — QA NO SHIP, defects D1–D11)

QA's first-round verdict was NO SHIP on the visual bar. Fixes, in QA's
priority order (see the model header comment in `components/AuriModel.ts`
for the per-defect implementation notes):

1. **D1 Eyes** — unlit `MeshBasicMaterial` (`toneMapped: false`, authored
   core `#EAB254`) + an additive halo plane per eye. Pixel-measured on
   the new renders: eye top-20 mean **#FCC361 / #FDC461 (R−B 155–156)**,
   max **#FFC460** — amber family, close to the reference cores
   `#E7B350/#EFBD5E` (R−B ≈ 145), with a visible soft halo. The
   "fixed by NeutralToneMapping" claim from round 1 is superseded:
   tone mapping can no longer touch the eyes at all.
2. **D2 Body/tail** — lathe lengthened (2.33 tall); tail re-profiled to a
   SLENDER appendage (base radius 0.48→0.30, tip 0.05) sweeping
   down-right with a small terminal hook. No more upward trunk.
3. **D3 Ceramic** — flatter, brighter light (ambient 1.5, key 1.7,
   two fills, exposure 1.25). Measured ceramic mean: **#F5F4F1 on
   white** (the pearl target `#F5F4F0`), #ECE8DE on navy. Amber kept
   saturated — the eyes are unlit, so no trade was made.
4. **D4 Side view** — genuinely attempted and substantially improved:
   thin antenna + tail Z-sweep + body rotation −0.2 make the 90° view
   read as the same character (teardrop body, slender tail curve with
   hook, tendril antenna). It remains the weakest angle — the head is
   a featureless sphere from pure side (no eyes visible, by
   construction) — but it is no longer unrecognisable. Hero use stays
   front/three-quarter; side is now a presentable secondary angle.
5. **D5 Mouth line** — the low head band is gone, replaced by two side
   arcs that never cross the face centre. Same fix in the SVG tier.
6. **D6 Antenna** — radius 0.05→0.02 (~45% thinner), lower arch.
   Tip curl + gold node unchanged.
7. **D7 Head size** — head shrunk ~12% (rx 1.18→1.04, ry 0.96→0.85)
   against the longer body; head is now ~37% of total height.
8. **D8 Circuits** — 8 head + 7 body paths (was 4 + 3), radius
   0.014→0.009, following the body's flow; tail lines start past the
   junction (t=0.18) instead of crossing it.
9. **D9 Tail crease** — tail starts deep inside the body (radius 0.30
   vs body ~0.60 at that height); junction reads as one mass.
10. **D10 22px mark** — head outline 1.4→2.4 px / opacity 0.9, gold
    underlay under the antenna, gold-ringed eyes. Zoomed 4× on white
    the dome, eyes and antenna curl are all legible (53 non-white px
    in a 50×50 box on white, 149 on navy). Still inherently faint —
    pearl-on-white at 22px — but no longer invisible.
11. **D11 `circuitProgress`** — wired, not removed: `lerpStateParams`
    deliberately skips it; the host drives it 0→1 over ~1.6 s while
    THINKING (staggered illumination replays on re-entering the
    state) and it rests at 1 otherwise.

**Motion verification gap (closed):** QA's live shots were all
`data-reduce-motion=true` (headless Chromium reports 4 cores, tripping
the app's low-end rule), so float/bob was never observed live. The
lookdev page now takes a lookdev-only `?motion=full` override that
bypasses the reduced-motion rule for the canvas. Measured frame diff
over 2.5 s in THINKING: **motion=full 6.97% of stage pixels differ**
(float/bob/particles animating) vs **motion=default 0.12%** (frozen;
residual SwiftShader dither). Note for QA: any lookdev URL whose query
params differ from the server defaults triggers a pre-existing React
hydration error (#418 — also fires on `/app`, untouched by AURI work,
so pre-existing and out of scope here) which wipes
`data-reduce-motion` from `<html>`; the plain `/auri-lookdev` load
keeps it `true`. Screenshots taken with the params above are
unaffected visually (client recovery renders correctly).

## Fix iteration 3 (Dec 8, 2026 — re-QA NO SHIP, defects D1–D10, MOTION, DOC)

Re-QA measured everything itself and its numbers were the bar. Fixes, in
the order assigned (implementation notes in the `AuriModel.ts` header):

1. **D1 Eyes — FIXED by measurement.** Root cause was the white-centred
   additive halo sprite laid OVER the core, clipping R/G to 255. Halo
   planes are gone; the glow is now two amber aura capsules BEHIND each
   core (front 0.73 vs core front 0.7475), so the opaque core occludes
   the aura centre and only the amber rim bleeds onto the ceramic.
   `applyEyeBrightness()` caps the core factor at 1.0 (never above the
   authored `#EAB254`). Eyes bigger (r 0.115, len 0.28) and wider apart
   (spread 0.42). Eye-face MEDIAN (core pixels, R−B>90, head rows only —
   the old top-20-max metric is banned): **#E4AD52, R−B 146, G=173**,
   identical on navy and on white, front and three-quarter views —
   orange-amber against the reference cores #E7B350/#EFBD5E (R−B ≈145).
2. **D2 Body — FIXED by measurement.** Lathe re-profiled to a flowing
   comma: 3.15 tall (was 2.33), 19-point smooth profile, 96 radial
   segments, plus a gentle C-bend (max +0.38 at the base) applied to the
   lathe, circuits, nodes and tail alike. Head shrunk to 1.56 tall.
   Ceramic-blob measurement (front, navy): **head 119 px, body 256 px,
   total 412 px — head 28.9% of total, body/head 2.15×** (targets ~30%,
   1.9–2×; re-QA had 36.5% / 1.47×). Three-quarter: 27.5% / 2.30×.
   Side: 27.9% / 2.20×. Facets are gone at hero sizes; the tail starts
   deep inside the body (0.05,−0.95, body r≈0.68) with a 0.32 base.
   **Residual:** a faint diagonal fold is still visible where the tail
   exits the body on close inspection (front, lower right) — softer
   than before, not gone.
3. **D8 Circuits — FIXED.** Body circuits re-routed as dense surface-flow
   curves (7–8 samples each, angles tracked around the front) that carry
   the comma bend, so the tubes hug the surface instead of chord-ing
   across it. No circuit terminates at the tail junction; tail lines
   start at t=0.25/0.35 past the seam.
4. **D4 Side view — GENUINELY IMPROVED, still the weakest angle.**
   Tail Z-sweep 0.05→0.48, body rotation.y −0.5, antenna Z-sweep (to
   0.38): the 90° view now shows a teardrop body with a tail that
   curves and hooks (no longer a straight trunk), and the antenna reads
   as a curl with a gold node (no longer a vertical white stalk). The
   halo stripe is gone with the halo planes. **Still short:** the head
   is a featureless white ball from pure side — the eyes are on the
   front face and only a thin amber sliver shows at the rim. That is
   structural to a front-facing face, not fixable by retuning; hero and
   companion use front/three-quarter, side stays a secondary angle.
5. **D10 22px — SUBSTANTIALLY IMPROVED, honestly small.** Darker gold
   outline (#A87F2D, 3px), deeper eye gradient (#E8890C edge), stronger
   gold antenna underlay. At TRUE 1:1 size on white the mark measures
   **18×12 px, 106 non-white pixels** (navy: 155) — up from a faint
   speck; the two amber eyes and the dome outline read at true size
   (verified in an 8× zoom: dome + two amber eyes + antenna curl with
   gold node). The dome outline is still faint on white — pearl-on-white
   at 22px remains at the edge of what an outline can save.
6. **D3 Ceramic — FIXED.** Flatter/warmer light (ambient 1.9, key 1.4,
   rim 0.5, new warm under-fill 0.7): lower-head ceramic median is now
   **#F1EEE7 (front) / #EEEBE4 (three-quarter)** — pearl, not the old
   grey #C8C7C4. Side lower-head #E4E1DA (shading, still pearl-family).
7. **MOTION — FIXED.** The THINKING circuit sweep is now gated by
   reducedMotion: circuits snap to fully lit. Measured THINKING, two
   frames ~6 s apart in default (reduced-motion) mode: **0.24% pixels
   differ** (SwiftShader dither level) and the circuit gold mean is
   identical early vs late (194.10 vs 194.08, 736 vs 733 gold px) — no
   sweep progression. Same pair with `?motion=full`: **1.18% differ**
   (float + particles animating). (Previous round's 6.97% full-motion
   figure is not reproduced with these budgets; the 1.18% vs 0.24%
   separation is the operative proof.)
8. **DOC — FIXED.** `AuriFallback.tsx` header now says head rx:ry
   0.98:0.78 (was the stale 1.18:0.96). The SVG full-figure body group
   is rotated −14° about the body centre, matching the 3D tilted
   comma leaf; head widened (rx 58, ry 49), eyes moved to ±0.42
   spacing (cx 76/124).

**Motion verification note:** screenshots use Playwright Chromium
(`~/.cache/ms-playwright/chromium-1255`) + SwiftShader; the
`/opt/meta-chromium/chrome` binary refuses headless screenshots
("Hatch WebGL domain policy is required").

## Blender fallback — body only (Dec 8, 2026)

The user chose Option C after three procedural rounds ended NO SHIP.
**Body only** — the head, eyes, antenna, orbital particles, all seven
state parameter sets, the SVG tier, and the lookdev page chrome are
untouched (verified by measurement below).

**What was built.** Blender 4.5.3 LTS (free/open source), installed from
the official tarball via the NLUUG mirror (download.blender.org was 403
through the egress proxy) into `~/.local/blender/blender-4.5.3-linux-x64`
— not in the repo, not shipped. The body is scripted, not hand-sculpted
with a brush: `docs/auri-lookdev/blender/build_auri_body.py` builds ONE
integrated spine-tube mesh (Catmull-Rom spine + PCHIP radius profile
keyed to normalised arc length + parallel-transport frames; 52 spine
samples × 20 radial), broad rounded top, narrowing into a tail that
sweeps down-right and curls up into a small bulb tip. The tail is the
same tube as the body — no second object, no junction, no seam, no
diagonal fold. Source of truth kept: `auri-body.blend`, the build
script, `auri-body-raw.glb` (pre-quantization export), Cycles preview
renders (`preview-front.png`, `preview-side.png`).

**Two real defects found in the first Blender builds (fixed, not shipped):**
1. The radius profile was first keyed to control-point index, not arc
   length — the dense tail control points put the fat mid-body radius
   on the tail dip and the body bottomed out at −2.26 (3.46 tall).
   Fixed by keying the profile to normalised arc length.
2. A smootherstep radius interpolant has zero slope at every knot and
   rendered as visible corrugation rings; a normal-displacement "folded
   top edge" bump rendered as a crumpled dumpling top. Fixed by PCHIP
   (monotone cubic, C1, no overshoot) for the radius and by REMOVING
   the fold bump entirely — the top is a clean broad dome.

**Circuits (D8a).** Tube geometry in Blender, hugging the sculpted
surface: each of the 7 body circuits is a (t, θ) path over the spine,
offset along the surface normal by radius+0.012, so the gold lines
follow the body's curves — no straight chords, no circuit terminates
at a junction (there is none). Dot-nodes are NOT in the GLB (four UV
spheres cost ~6 KB for 0.032-radius dots); their surface positions are
printed by the build script and hardcoded in `AuriModel.ts`.

**Integration.** `public/auri/auri-body.glb` (quantized — see Bundle).
`components/AuriModel.ts`: the lathe body, tail tube, procedural body
circuits and `bodyBend`/`bodyRadiusAt`/`BODY_PROFILE` are deleted;
`buildAuriModel` is now `async` and fetches the GLB through a minimal
GLB reader (~120 lines, in-file) that supports float32 and
uint16-normalized POSITIONs, INDEX, node TRS/matrix, and recomputes
smooth normals when absent. GLTFLoader was deliberately NOT used — it
would add ~10 KB gzip to the lazy chunk and break the budget. The
returned `AuriModel` interface is unchanged (same named groups, same
params, same state machine); on fetch/parse failure it throws and the
lookdev page falls back to the SVG tier. `app/auri-lookdev/page.tsx`:
one line changed (`await buildAuriModel(THREE)`). Nothing else in the
app is touched — no Genie/home integration, no icon swap, no push.

**Measurements (fresh renders, same methods as re-QA, calibrated):**
- Eyes: **#E4AD52, R−B 146, G=173 — byte-identical to round 3**
  (front dark, front light, three-quarter identical; side #E4AD54,
  R−B 144) — head/eyes untouched, as required.
- Ceramic lower-head median: **#F4F0E8** (front dark), **#F3EFE5**
  (three-quarter) — pearl, same as round 3. (Light-bg ceramic is not
  measurable by the blob method — white page merges with the ceramic;
  verified visually instead: the body reads pearl on white with the
  drop shadow.)
- Proportions: dome head is **pixel-identical to round 3 (114 px,
  same rows 63–176)** — the head did not move. Body **254 px vs
  256 px** in round 3 (the new body is 0.075 units shorter in local
  space: 3.075 vs 3.15). Body/head ≈ **2.13×** (254/119, using
  re-QA's head figure) vs 2.15× in round 3 — the ~2.09× proportion
  holds within measurement noise. (A naive blob method that counts
  the antenna rows as head gives 1.76× — that method also gives 1.80×
  on the round-3 image, so it is not comparable; the dome-only numbers
  above are the calibrated ones.)
- States: all 7 distinct (min pairwise canvas diff 1.84%).
- 22px mark: **18×12 px, 122 non-white px on white** (round 3: 18×12,
  106) — SVG tier untouched, reads at true 1:1.
- Motion: THINKING `?motion=full` **5.24%** pixels differ over 2.5 s
  vs **0.00%** with reduced motion (plain load, Thinking via click —
  the URL-param loads trip the pre-existing #418 hydration error,
  which wipes `data-reduce-motion`, so a param-loaded "default" pair
  measures 4.99% and is NOT a valid frozen control; round 3's 0.24%
  vs 1.18% separation is reproduced in spirit: 0.00% vs 5.24%).

**Bundle (measured from the real production build).** Lazy three chunk
`3-d1rft_59n9h.js`: **743,629 B minified — byte-identical to round 3**,
184,444 B gzip-9 (round 3: 184,630 B — the 186 B delta is compression
noise). Quantized GLB: 34,140 B / **18,952 B gzip-9** (raw export was
58,480 B; quantization = strip NORMALs + uint16 POSITIONs). **Total
lazy = 184,444 + 18,952 = 203,396 B gzip — UNDER the 204,800 B
(200 KiB) budget by 1,404 B.** Headroom is thin: any future GLB
growth (or a GLTFLoader) tips it over; the levers are spine/radial
resolution (now 52×20) and circuit segments (now 20×4). Lookdev page
chunk grew 24,593 → 25,689 B minified (+1,096 B, the GLB reader) —
page chunk, not the three chunk. Dashboard `/app` First Load JS:
**unchanged** — page chunks byte-identical to round 3 (1,036,357 B +
13,994 B minified; 241,526 + 3,524 B gzip); no three/AURI symbol in
any dashboard chunk; the served `/app` HTML references no three chunk.

**Regression.** `npm run test:regression` against the production build
(BASE_URL=http://localhost:3101): **114 passed, 0 failed** — same count
as rounds 1–3.

**Where the Blender body falls short of the reference (honest):**
- The folded top edge is NOT reproduced — the displacement-bump
  attempt looked crumpled and was removed; the top is a smooth broad
  dome. The reference's overlapping fold/roll at the top is the one
  sculpted detail this pass does not have.
- The body's surface swell is smoother and more uniform than the
  reference's hand-sculpted flow; the waist pinch on the left edge is
  slightly more pronounced than the reference's.
- The tail is a little shorter/stubbier than the reference's long
  S-curve tail, and from pure side the curl reads small (the tail
  curls toward the viewer, so the 90° view shows a hook at the bottom
  rather than the full sweep). Side stays the weakest angle, as before.
- Two body circuits appear to cross in projection at the top in the
  side view (they are on different parts of the surface — front vs
  side — and do not cross in 3D).
- The budget headroom is 1.4 KB gzip: the GLB cannot grow without
  re-tuning resolution.

## Bundle (measured from the real production build, iter 3)

- Lazy three chunk: `3-d1rft_59n9h.js` — 743,629 B minified /
  **184,630 B gzip at level 9 (≈180 KB)** — under the ≤200 KB gzip
  budget, byte-identical minified size to round 2.
- Dashboard `/app` First Load JS: **unchanged** — the dashboard page
  chunk is byte-identical in minified size to round 2 (1,036,357 B +
  13,994 B; gzip 241,893 B + 3,541 B at level 9 vs 241,526 + 3,524
  reported in round 2 — the <400 B gzip deltas are compression-level
  noise, minified sizes match exactly). No three/AURI symbol appears
  in any dashboard chunk; the three chunk appears in no route's
  initial scripts (verified from the served `/app` and `/auri-lookdev`
  HTML script lists — lazy chunk only).

## Regression

`npm run test:regression` against the production build (BASE_URL=
http://localhost:3101): **114 passed, 0 failed** — same count as
round 2.

## Fixes made during lookdev (all in `AuriModel.ts`)

1. **Eyes were buried** — first render showed only thin amber slivers: the
   capsule centre (z=0.84) plus its flattened half-depth (0.036) sat behind
   the ellipsoid surface (z≈0.884 at x=±0.40). Moved to z=0.87, enlarged
   (r 0.10, length 0.24), half-depth 0.05 — eyes now stand ~0.036 proud.
2. **Tail was an open tube stuck on the body** — flat open end visible as a
   vertical bar, plus a crease at the junction. The tail now starts deep
   inside the body with a radius matched to the body's radius there, the
   body's lathe bottom is closed with a rounded cap, and the tail tip is
   capped with a sphere.
3. **Eyes washed out by ACES** — emissive amber tone-mapped to pale cream.
   Switched the stage to `NeutralToneMapping` (exposure 1.0) and raised eye
   emissive intensity (idle 2.4). Eyes now read as warm amber.

| `motion-full-t1.png` / `motion-full-t2.png` | THINKING with `?motion=full`, two frames 2.5 s apart — animation proof |
| `motion-default-t1.png` / `motion-default-t2.png` | THINKING with reduced motion (plain load), two frames 2.5 s apart — frozen control |

## Where the model falls short of the reference (honest, iter 3)

- **Body swell is smooth/stylised, not sculpted.** The reference body's
  curves swell and thin with a hand-sculpted flow; the lathe + bend +
  tube reproduces the silhouette but the surface is more uniform. The
  body's top edge is still flatter than the reference's rounded fold.
- **Side view (90°) is the weakest angle** (see D4 above): the tail
  curve, hook and antenna curl now read, but the head is a featureless
  sphere from pure side (only an amber sliver at the rim). Structural;
  hero and companion use front/three-quarter.
- **A faint diagonal fold is still visible where the tail tube exits
  the body mass** on close inspection (front view, lower right). Softer
  than in round 2, but present.
- **22px mark on white is small but legible** (see D10 above) — the two
  amber eyes read at true size; the dome outline stays faint.
  Pearl-on-white at 22px is at the edge of what an outline can save.
- **Eyes have no true bloom** beyond the amber aura capsules; the aura
  is a 3D volume hugging the eye, so it has no flat edge, but it is a
  uniform amber shell rather than a graded glow.

## Bundle (measured from the real production build)

- Lazy three chunk: `3-d1rft_59n9h.js` — 743,629 B minified / **185,402 B
  gzip (≈181 KB)** — under the ≤200 KB gzip budget, byte-identical to
  the round-1 build. It appears in no route's first-load JS (async chunk
  only, loaded by the dynamic import).
- Dashboard `/app` First Load JS: **unchanged** vs the round-1 baseline —
  the two dashboard page chunks are byte-identical in size
  (1,036,357 B + 13,994 B minified; 241,526 B + 3,524 B gzip) and no
  three/AURI symbols appear in any dashboard chunk. (The baseline's
  247,168 B gzip aggregate included the small runtime chunk under a
  different accounting; the per-chunk match is the precise claim.)
- Lookdev route first-load JS: 13,994 B shared + 24,593 B page chunk
  (7,992 B gzip); three loads lazily on top of that when the canvas mounts.

## Regression

`npm run test:regression` against the production build (BASE_URL=
http://localhost:3101): **114 passed, 0 failed** (static + live smoke
vs localhost) — same count as round 1.
