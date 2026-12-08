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

## Where the model falls short of the reference (honest)

- **Body swell is smooth/stylised, not sculpted.** The reference body's
  curves swell and thin with a hand-sculpted flow; the lathe + tube
  reproduces the silhouette but the surface is more uniform, and a faint
  crease remains where the tail emerges from the body mass.
- **Side view (90°) is the weakest angle.** The tail sweeps in the x–y
  plane, so from the side it foreshortens into a dangling trunk below the
  body instead of a flowing comma. The hero/companion will be seen
  front/three-quarter, where it reads correctly — but the pure side view
  is not a beauty angle.
- **Eyes have no glow halo.** The reference eyes bloom softly into the
  ceramic. Ours are flat emissive capsules; they read clearly but lack
  the bloom. (A sprite halo is a possible Phase 1 polish.)
- **Ceramic is a touch grey under Neutral tone mapping** vs the reference's
  bright pearl white; the trade-off was made to keep the amber saturated.
- **22px mark on white is faint** — pearl-on-white relies on the hairline
  gold outline; on light backgrounds the mark needs a slightly stronger
  outline in Phase 1.

## Bundle (measured from the real production build)

- Lazy three chunk: `3-d1rft_59n9h.js` — 743,629 B minified / **185,402 B
  gzip (≈181 KB)** — under the ≤200 KB gzip budget. It appears in no
  route's first-load JS (async chunk only, loaded by the dynamic import).
- Dashboard `/app` First Load JS: **unchanged, byte-for-byte**, vs a
  baseline build of `genie-first-home` @ 15bf5a2 — same two chunks
  (1,036,357 B + 13,994 B minified; 247,168 B / ≈241 KB gzip). No three
  symbols in any dashboard chunk.
- Lookdev route first-load JS: 13,994 B shared + 22,419 B page chunk
  (7,498 B gzip); three loads lazily on top of that when the canvas mounts.

## Regression

`npm run test:regression` against the production build: **114 passed,
0 failed** (static + live smoke vs localhost).
