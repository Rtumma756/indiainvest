# AURI Phase 2 — Third Diagnosis: the character ignored the user's explicit "motion ON" override

**Date:** Dec 9, 2026 (~03:20–04:00 EST). **Target:** https://indiainvest-ah4dkojm1-rtumma756.vercel.app/app
(Preview dpl_C734Brxw7N4cakbgLHhxoctvY5HM, commit f8597c0). **Fix included:**
one-line change in `components/auri/AuriCharacter.tsx`, verified locally
(canvas mounts in the exact failing scenario), regression 114/0, pushed for
a fresh Preview + independent QA.

## Verdict

**Round 2's mechanism is WRONG; the real cause is a code divergence that
round 1's fix left behind.** `AuriCharacter.readReducedMotion()` checked the
raw OS media query — `matchMedia("(prefers-reduced-motion: reduce)")` —
directly, bypassing the stored `"off"` override that the layout inline
script, the `useReducedMotion` hook, and the Reduce-motion toggle all
honor. When `localStorage` is `"off"` **and** the browser reports
`prefers-reduced-motion: reduce`, the app shows "motion ON" (toggle NOT
pressed, `data-reduce-motion="false"`) while the character silently takes
the SVG tier. The probe variant `ls-off-mm-reduce` reproduces the UAT
symptom **exactly**, including the toggle state; no other variant does.

## Why round 2 was wrong

Round 2 blamed a persisted `localStorage 'on'`. The re-run UAT
(03:11–03:14 EST Dec 9) disproved it: the toggle was initially NOT
pressed (`aria-pressed=false`, "▶ Reduce motion"). The toggle reflects
`useReducedMotion()` → `getReducedMotion()`, which returns `true` for
stored `"on"`. Not pressed ⟹ stored ≠ `"on"`. Round 2 never checked the
toggle, and its two H1 branches (stored `"on"` vs OS reduce) were treated
as one mechanism — they are not: the `"off"` override splits them.

## The divergence, in code

Three places implement reduced-motion, and two of them agree:

| Source | Logic | Stored `"off"` + OS reduce |
|---|---|---|
| `app/layout.tsx` inline script (pre-hydration) | `"on"` → true; `"off"` → false; else OS query | `data-reduce-motion="false"` |
| `use-reduced-motion.ts` `getReducedMotion()` (hook, toggle) | same priority order | `false` → toggle NOT pressed |
| `AuriCharacter.tsx` `readReducedMotion()` (**before this fix**) | attribute `=== "true"` **OR raw `matchMedia` reduce** | **`true` → SVG tier** |

`getReducedMotion()` and the attribute agree in every case (the script
implements the same priority order). The character's extra raw-media-query
clause was the only disagreement. The only code path that writes
`"off"` to `localStorage` is the toggle itself
(`setMotionPreference`, called only from `app/app/page.tsx:973`), so the
`"off"` in the shared cloud-browser profile was set by an earlier toggle
use in that profile — who/when is not determinable from here, and does
not affect the fix: whatever set it, the character must honor it.

## Evidence

### Q1 — Stale chunk: RULED OUT
Live `GET /app` → HTTP 200, 21,568 B. All 9 initial JS chunks
downloaded from the live Preview (saved in `served-chunks/`):
**zero** occurrences of `hardwareConcurrency`, `deviceMemory`,
`isLowEndDevice` in the HTML or any chunk; the inline script is the
fixed version (`m==='on'||(m!=='off'&&matchMedia…)`). Chunk names/sizes
identical across two fetches 4 minutes apart. The lazy Auri chunk is
not in the initial 9, but the live probes fetch it and behave exactly
as the f8597c0 source says. Served code is the fix commit.

### Q2 — Every SVG-tier path in the shipped `AuriCharacter.tsx`
Exhaustive list (read at f8597c0; no other gate exists):
1. `reducedMotion` → tier `svg-reduced-motion`: attribute `"true"` OR
   raw `matchMedia` reduce. **This is the bug** (see table above).
2. Error-boundary renderer failure / `webglcontextlost` → tier
   `svg-failed`: canvas unmounts, `[AURI] canvas failed…` is logged.
3. The `!ready` cover is a static SVG under a transparent canvas —
   it always has a `<canvas>` in the DOM, so it cannot explain the UAT.
`components/Auri.tsx` (Phase 1 host) has the same raw-matchMedia
pattern but is **unimported dead code** (kept as the one-revert
rollback) — left untouched, noted for a later cleanup. The lookdev page
(`app/auri-lookdev/page.tsx:132`) has the same pattern on a dev-only
page — left untouched, noted.

### Q3 — OS reduced-motion of the cloud browser: not directly readable
No access to that machine's OS settings, and the UAT tooling cannot run
JS. What would prove/disprove it: reading `matchMedia` in that browser.
Indirect proof is conclusive enough: the page's own media-query read is
the only remaining input once the toggle observation rules out stored
`"on"` (see the case analysis in the Verdict), and the probe below shows
that input + stored `"off"` reproduces the symptom exactly. The fix
makes the question moot for the UAT: after it, the character honors
`"off"` whatever the OS reports.

### Q4 — WebGL in the UAT-like browser: RULED OUT as the UAT cause
New `webgl-off` probe (Chrome `--disable-webgl --disable-webgl2`,
verified `getContext('webgl2')` → null):
`[AURI] tier=canvas` @ 7.6 s → `[AURI] canvas failed… Error:
THREE.WebGLRenderer: Error creating WebGL context` @ 7.8 s →
`[AURI] tier=svg-failed`. Canvas count **0** — round 2's claim that "a
render failure leaves the canvas in the DOM" is **false** for
renderer-creation failure (the error boundary unmounts the canvas; the
claim holds only for GLB/Draco fetch failure, where the renderer
already exists). Toggle NOT pressed, zero `/auri/*` requests — but the
figure is **ANIMATED**: bob/blink/glow classes all present, bob top
176.63 → 177.84 over 1.5 s (and 178.66 → 176.26 in the
`webgl-off-ls-off` run). The UAT observed a **static** figure (pose
identical across screenshots minutes apart, reported twice). A bobbing
figure rules (c) out, subject to the UAT's visual comparison having
caught a ±5 px bob — the bob is subtle, so this is stated as ruled
out on the balance of the evidence, not as a logical certainty. The
`ls-off-mm-reduce` reproduction (static by construction, no animation
classes at all) needs no such caveat.

### Full probe matrix (live Preview unless noted)

| Variant | Canvas | Tier | Toggle | Figure | `/auri/*` | #418 |
|---|---|---|---|---|---|---|
| default (round 2a) | 14.4 / 17.0 s | canvas | — | 3D | GLB+Draco 200 | 0 |
| ls-off (fix3) | 12.8 s | canvas | not pressed | 3D | GLB+Draco 200 | 0 |
| ls-on (round 2b) | never | svg-reduced-motion | pressed | static | none | 1 |
| mm-reduce (round 2c) | never | svg-reduced-motion | pressed | static | none | 1 |
| **ls-off-mm-reduce (fix3)** | **never (95 s)** | **svg-reduced-motion** | **not pressed** | **static** | **none** | **0** |
| webgl-off (fix3) | never | svg-failed | not pressed | ANIMATED (bob Δ1.2 px/1.5 s) | none | 0 |
| webgl-off-ls-off (fix3) | never | svg-failed | not pressed | ANIMATED (bob Δ2.4 px/1.5 s) | none | 0 |

Only `ls-off-mm-reduce` matches **all** UAT observations (no canvas,
toggle NOT pressed, static figure, everything else working). Note the
`#418` fingerprint differs: it fires when the toggle state disagrees
server-vs-client (stored null + OS reduce), but NOT in the `"off"` +
reduce case (server and client agree the toggle is off) — so its absence
in a UAT console would not have distinguished (b) from (c) anyway.

## The fix (commit on `auri-production`, see coordinator report for hash)

`components/auri/AuriCharacter.tsx`, `readReducedMotion()` only — now
reads **only** the `data-reduce-motion` attribute (the single source of
truth; it and `getReducedMotion()` agree in every case). The raw
`matchMedia` clause is deleted, with a comment explaining why it must
not come back. One file, +19/−4 (mostly the comment). No change to the
hook, the inline script, the toggle, or the registry copy (no sync
needed). `Auri.tsx` (dead) and the lookdev page (dev-only) keep the
old pattern — noted, not changed; a later cleanup can align them.

**Local verification of the fix** (production build of the fixed tree,
`next start` :3128):
- `tsc --noEmit` clean; `next build` clean (10/10 pages).
- `BASE_URL=http://127.0.0.1:3128 npm run test:regression` →
  **114 passed, 0 failed**.
- Decisive probe — `ls-off-mm-reduce` against the fixed local build:
  **canvas at 5.7 s**, `[AURI] tier=canvas` @ 2.8 s, GLB 200 @ 5.9 s,
  Draco 200 @ 6.3 s, 0 exceptions, toggle NOT pressed,
  `data-reduce-motion="false"`, `mmReduce=true`, `lsMotion="off"`.
  Before the fix the identical variant gave no canvas in 95 s. The
  divergence is closed.

## Bundle

Fix is ~1 line of logic; bundle impact is noise-level (QA to re-measure
with the §7 method on the fresh Preview). Pre-fix numbers stand until
then: lazy total **324,075 B** vs the 204,800 B budget — the budget
decision stays open with the user.

## Still owed (parent's job)

- Independent QA verdict on the fresh Preview (spawned by this round).
- **Live-browser UAT re-run** on the fresh Preview (parent's browser
  task — this round cannot operate the cloud browser): the bar is the
  rigged 3D character visibly rendering and animating. Note for the
  UAT: the shared profile's `localStorage` may still hold `"off"` —
  that is now FINE (the fix honors it); the UAT should still record
  the toggle state, `data-auri-tier`, and whether the figure animates.
- Phone test remains the final proof (real-device mount time,
  Live/cloud-TTS RMS mouth).

## Open items

1. Who/when set `localStorage "off"` in the shared cloud-browser
   profile — not determinable from here; does not affect the fix.
2. The cloud browser's OS `prefers-reduced-motion` value — not
   directly readable; moot after the fix for the `"off"` case.
3. `AuriCharacter` captures `reducedMotion` once at mount
   (`useState(readReducedMotion)`) and never re-reads it — toggling
   reduce-motion after mount does nothing to the character until
   reload. Pre-existing, out of scope, noted (the UAT reloaded, so it
   did not affect this diagnosis).
4. `components/Auri.tsx` (dead) and `app/auri-lookdev/page.tsx:132`
   (dev-only) still carry the raw-matchMedia pattern — later cleanup.

## Evidence files (this directory)

- `probe-fix3.mjs` — probe driver (CDP, 5 s sampling; variants
  default | mm-reduce | ls-off | ls-off-mm-reduce | webgl-off |
  webgl-off-ls-off; records toggle state, animation classes, bob
  position, WebGL availability).
- `probe-ls-off-mm-reduce.json` + `-{5,30,60}s.png` — live Preview,
  pre-fix: reproduces the UAT symptom exactly.
- `probe-webgl-off.json` + `-{5,30,60}s.png` — renderer failure:
  svg-failed, ANIMATED. (The first attempt died with the VM service
  restart at ~30 s; the complete re-run overwrote the screenshots and
  JSON cited here.)
- `probe-webgl-off-ls-off.json` + screenshots — svg-failed, ANIMATED.
- `probe-ls-off.json` + screenshots — control: canvas at 12.8 s.
- `probe-local-fixed-ls-off-mm-reduce.json` + screenshots — fixed
  local build: canvas at 5.7 s in the failing scenario.
- `served-app.html`, `served-chunks/` (9 chunks) — served-code
  evidence for Q1.
- `qa-relay-fix3.mjs`, `relay-18091.log` — egress relay (own port;
  reads credentials from env only, nothing logged).
- `local-server-fix.log` — fixed local prod server log.
- Prior rounds: `../qa-phase2-fix/FIX-REPORT.md`,
  `../qa-phase2-fix2/DIAGNOSIS.md`,
  `~/workspace/indiainvest/QA-REPORT-auri-phase2-fix.md`.

## Environment notes (for reproducibility)

- VM service restarted mid-round (~08:23 UTC): `/tmp` was wiped
  (relay script + chunk downloads lost; re-created from the repo copy
  into this workspace directory). Evidence that matters is kept here,
  in the workspace, not `/tmp`.
- Relay on :18091 was restarted after the restart; egress was up
  throughout (direct curl 200). The webgl-off probe's first attempt
  died with the restart at ~30 s (screenshots kept); the complete
  re-run is the JSON cited above.
- `probe-fix3.mjs` screenshots at 5/30/60 s (not 120 s); waits
  60–90 s per variant.
