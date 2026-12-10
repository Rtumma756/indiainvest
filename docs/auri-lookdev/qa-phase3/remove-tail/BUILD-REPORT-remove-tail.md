# BUILD REPORT — AURI: remove the genie tail, keep the upper body

- **Date:** Dec 10, 2026
- **Branch:** `auri-phase3-redesign` (base commit `9702226`, the hero sizing-fix)
- **User direction:** "Auri - remove the genie tail - keep the upper body." (Dec 10, 2026)
- **Scope:** runtime removal of the separable tail mesh + SVG fallback tail. No merge to main, no production touch.

## What changed

### 1. `components/auri/AuriRiggedModel.tsx` — 3D tier (shipped path)
In `loadAuriRig`, immediately after `loader.loadAsync(GLB_URL)` and BEFORE the
`scene.traverse` that collects `fadeMaterials` / clones chest-bar materials:

- `scene.getObjectByName("AuriTail")` → `removeFromParent()`, then dispose its
  geometry and material(s).
- Short comment cites the user direction (Dec 10, 2026) and why runtime removal
  is safe.

Verified before editing (from `public/auri/auri-v3.glb` JSON chunk): `AuriTail`
is mesh index 41 / node 61, a single-primitive skinned mesh on bones
TailA/TailB/TailC — NOT baked into a merged mesh. No controller code references
the tail mesh by name; animation clips (`idle`, `listening`, `speaking`) still
key the tail bones, which is harmless with no mesh skinned to them. The tail
material therefore never enters `fadeMaterials` and no controller handle sees it.
Everything else identical: eyes/mouth morph handles, chest-bar clones,
antenna-tip clone, fade-material collection, `dispose()`.

### 2. `components/AuriFallback.tsx` — SVG fallback tier (`<AuriSvg>`)
- Deleted the two tail `<path>` elements (gold underlay `strokeWidth 15` +
  pearl stroke `strokeWidth 13`, path starting `M 136 192 ...`) inside the body
  group.
- Header comment and body-group comment updated to record the tail's removal.
- Body path, head, antenna, eyes, circuits, viewBox unchanged.
- `<AuriMark>` (22px, head only, no tail) untouched.

### 3. Stale comments only
- `components/auri/AuriScene.tsx:187` — "(z=8 clipped the antenna/tail …)" →
  "(z=8 clipped the antenna …)".
- `components/auri/AuriAnimationController.ts:826` — "authored BLEND materials
  (tail, holo) stay transparent" → "(holo) stays transparent" (the tail
  material no longer exists in the scene).

### Deliberately untouched
- `components/AuriModel.ts` — old procedural model still has a tail, but it is
  used ONLY on the `/auri-lookdev` diagnostic page, never on the shipped AURI
  path. Left alone per task.
- All 11 states + sleeping, animations, lights, camera, materials, sizing code:
  unchanged.

## Verification (local production build, `npm run start -p 3105`)

- `npx tsc --noEmit` — clean (exit 0).
- `npm run build` — clean (compiled + static pages, exit 0).
- `npm run test:regression` — **114 passed / 0 failed** (matches the pre-change
  114/0).
- Headless probe (reuse of `hero-size-fix/size-probe.mjs`, copied to this
  directory): hero mascot **304px @ 390px**, **354px @ 540px** (one-off CDP
  probe), **432px @ 1440px**; scroll minimizes to the 76px floating assistant
  and expands back to full size; panel-open behaviour unchanged; **zero console
  errors** at both viewports.
- Visual comparison (screenshots in this directory vs `../hero-size-fix/`):
  - Before (`390-browsing.png` in hero-size-fix): long golden tail sweeping
    down-right from the waist to the ground ring.
  - After (`390-browsing.png` here): **no tail** — figure ends at the waist
    ring; head, visor, eyes, antenna, arms, chest disc, torso unchanged, same
    pose and framing. (The idle turntable means the figure angle differs
    slightly between shots; the tail's absence is unambiguous.)
- Shipped bundle check: the SVG tail path string `136 192` is absent from
  `.next/static`; the only `AuriTail` string in the built chunks is the
  `getObjectByName("AuriTail")` removal code itself.

## Deployment

- Commit: `8887d53` — "AURI: remove the genie tail, keep the upper body"
  (full SHA `8887d5379e94f27adadc306fda9b36b9d48bb6c2`), pushed to
  `origin/auri-phase3-redesign` only. No merge to main, production untouched.
- Vercel Preview: **https://indiainvest-pjnsdnw0a-rtumma756.vercel.app**
- Vercel deployment ID: `dpl_DcdZ9koB4KxnvPQSNHcpuXtAdspF` — state **READY**.
- Inspector: https://vercel.com/rtumma756/indiainvest/DcdZ9koB4KxnvPQSNHcpuXtAdspF

## Notes / open questions

- None. Independent QA (separate verifier) still to run; no QA done by this
  build round. The user's phone test remains the final proof per standing rules.
