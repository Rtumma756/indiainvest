# AURI Phase 0 — lookdev notes (design lock)

Sandbox page: `/auri-lookdev` (direct URL only; no links from any app screen).
Reference: `docs/auri-reference.jpg`. Model: `components/AuriModel.ts`
(one procedural scene graph; seven states are parameter sets only).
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

## Where the model falls short of the reference (honest)

- **Body swell is smooth/stylised, not sculpted.** The reference body's
  curves swell and thin with a hand-sculpted flow; the lathe + tube
  reproduces the silhouette but the surface is more uniform.
- **Side view (90°) is the weakest angle** (see D4 above): recognisable
  now, but the head is a featureless sphere from pure side. Hero and
  companion use front/three-quarter.
- **The body's shaded side is still warm off-white** on navy
  (measured #ECE8DE) rather than pure pearl; on white it measures
  #F5F4F1, i.e. the target. The remaining warmth is directional
  shading, not a palette error.
- **22px mark on white is faint** (see D10 above) — legible at 4×
  zoom, subtle at true size. Pearl-on-white at 22px is at the edge
  of what an outline can save.
- **A faint diagonal seam is visible where the tail tube exits the
  body mass** on close inspection (front view, lower right). It reads
  as a fold rather than a crease, but it is there.
- **Eyes have no true bloom** beyond the additive halo planes; the
  halo is a flat plane, so from steep three-quarter angles its edge
  can be faintly visible as a soft rectangle at the eye's rim. Not
  noticeable at hero sizes.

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
