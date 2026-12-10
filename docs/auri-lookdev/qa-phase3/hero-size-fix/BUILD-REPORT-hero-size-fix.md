# AURI hero sizing fix — build report

**Date:** Dec 10, 2026 · **Branch:** `auri-phase3-redesign` · **User ask (Dec 9, ~10:44 p.m.):** "AURI preview is small, make it occupy the space" (viewing the Preview on his phone)
**Status:** Built, builder-verified locally, regression 114/0. Independent QA + live Preview verification still to run; production untouched.

## 0. What actually rendered small (measured, not assumed)

On the `c418fd4` Preview the home screen showed **no AURI figure in the hero at all** while browsing: the expand/minimize trigger was "expanded only while a conversation is open", so on first load the mascot was the 76px floating mini bottom-right and the hero was a short band of greeting text. When the panel was open the figure was a fixed 160px — and on a phone the fixed bottom-sheet panel covered all but ~19–81px of it. The user saw a small AURI in both states.

## 1. The fix (3 files, +120/−24)

**`components/GenieFace.tsx`**
- Viewport-scaled hero mascot (`useHeroMascotSize`): mobile (<768px) 78% of viewport width, capped by 42% of viewport height and 480px, floor 200px — **304px at 390×844**; desktop 30% of viewport width, 260–460px, capped by 60% of viewport height — **432px at 1440×900**. Minimized floating assistant stays 76px. SSR starts at the old 160px so server and first client render agree; the effect corrects on mount. Same canvas instance resizes via `stage.setSize` — no reload, no GLB reload.
- Trigger widened: the mascot is expanded in the hero whenever the hero is on screen (IntersectionObserver, threshold 0.3) or a conversation is open, and minimizes to the floating assistant only once the hero is scrolled out of view. Tapping the mini opens Genie and scrolls back to the top so the expanded figure is visible above the panel.
- Hero alignment: browsing → content centred in the full-viewport hero; panel open → top-aligned so the expanded figure sits near the top of the viewport above the fixed bottom-sheet panel.
- Panel-open compact (mobile only): while a conversation is open on a phone (<768px) the figure compacts to **160px**; measured Dec 10, only the crown/antenna (~19px) peeks above the bottom-sheet panel — the face sits just behind the panel's top edge (hero starts ~197px down, panel top ~248px). The compact keeps the figure from being fully hidden; putting the face fully above the sheet would need a shorter panel, a UX call, not a sizing fix. On desktop the panel is a side sheet that never covers the hero, so the figure stays big (432px) there.

**`app/globals.css`**
- `.genie-home.hero`: full-bleed (negative margins across the container-fluid gutters — NOT 100vw, which includes the scrollbar width and would overflow), `min-height: 100vh / 100dvh`, content vertically centred, square corners. Box-shadow kept.
- `.genie-hero-mascot`: fixed 160px removed — size now comes from GenieFace inline style. `.genie-hero-mascot-mini` still 76px, untouched.

**`components/auri/AuriCharacter.tsx`** — comments only (hero size is now viewport-scaled; 160 is the SSR/fallback default).

Untouched by design: the 11 states, the state machine, the GLB, the 12-state event wiring, the bundle (no new deps), the diagnostic page (still 480px), the reduced-motion/SVG tiers.

## 2. Builder verification (local `next start`, headless Chromium CDP probe)

Probe: `docs/auri-lookdev/qa-phase3/hero-size-fix/size-probe.mjs` (adapted from the phase-3 QA hero-size probe). Stills in the same directory.

| Check | 390×844 | 1440×900 |
|---|---|---|
| Hero full viewport (w×h, left edge) | 390×844, left 0 | 1190×900, left 250 (sidebar) |
| Horizontal overflow (`docScrollW` vs viewport) | 390 = 390, none | 1440 = 1440, none |
| Mascot browsing (panel closed, scroll 0) | **304×304 canvas** in hero | **432×432 canvas** in hero |
| Mascot scrolled past hero | 76×76 floating mini | 76×76 floating mini |
| Mascot back to top | 304×304 again, same canvas | 432×432 again |
| Mascot panel open (mic button) | **160×160 compact**, crown/antenna (~19px) peeks above the sheet; face just behind panel top edge, hero top-aligned | 432×432, hero top-aligned (side-sheet panel, hero uncovered) |
| Console errors | 0 | 0 |

Screenshots viewed: `390-browsing.png` (full pearl-white figure with gold tail, visor, antenna and ground ring fills the hero), `1440-browsing.png` (432px figure left, greeting + controls right, note/disclaimer visible).

**Final clean re-run (Dec 10, after the compact-size change):** the probe was re-run once, alone, after an earlier run stalled and its output file proved cross-contaminated by two concurrent probe processes sharing CDP port 9237 (mislabeled viewport lines, blank 1440 screenshots). The clean run (EXIT=0, ~67 s) confirmed every cell of the table above, including 390 panel-open at 160×160 with hero top-aligned and 1440 panel-open at 432×432, zero console errors at both widths. The `390-panel-open.png` still from that run shows the panel-open caveat plainly: only the crown/antenna peeks above the bottom sheet; the face is behind the panel's top edge (figure top 229px, panel top 248px).

**Known trade-off, measured:** on a 390×844 phone the hero content (304px figure + greeting + controls) is ~734px tall inside a hero that starts 197px below the top chrome, so the chips row and the "No account. No broker…" note/disclaimer sit just below the fold at scroll-0 — one short scroll away. The disclaimer text is NOT covered by the Ask Genie fab when scrolled into view (centred short lines; the fab sits right of them). The old D2 gate ("disclaimer visible at scroll-0") was written for the short hero and does not apply literally to a full-viewport hero; independent QA must verify the text is readable after a short scroll and the chips stay tappable.

## 3. Regression + bundle

- `npx tsc --noEmit`: clean.
- `npm run build`: clean.
- `npm run test:regression`: **114 passed, 0 failed** (same as before).
- Bundle: three chunk decoded 617,094 B (byte-identical to the phase-3 QA figure), AuriCharacter chunk 75,647 B (identical to the phase-3 QA local figure) — the lazy total is unchanged at **185,537 B brotli on Preview, ≤ 204,800 B budget**. The added code lives in the non-lazy app chunk (~1.5 KB).

## 4. Still to run

- Independent QA (separate pass, own probe): hero sizing at 390/540/desktop, expand/minimize trigger incl. scroll, panel-open visibility, disclaimer-text readability after scroll, chips tappability, 11 states + Talk arc spot-check, regression re-run, bundle re-measure on Preview.
- Live-browser UAT on the new Preview at desktop and 390px, then the user's phone test (final proof).
- Deploy: push to `auri-phase3-redesign` (Vercel Git integration builds the Preview). **Do NOT merge to production; main untouched.**
