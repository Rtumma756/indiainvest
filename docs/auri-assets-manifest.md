# Auri asset manifest (Dec 12, 2026 addendum)

Machine-readable twin: `public/assets/auri-manifest.json`.

## Now (shipped locally, not deployed)
Transparent photo crops from the user's reference mockup — WebP first,
PNG fallback, via `<picture>` in `components/AuriShell.tsx`
(`AuriOwlPicture` / `AuriPortraitPicture`):

| Asset | WebP | PNG | Size | Alpha |
|---|---|---|---|---|
| Owl (hero) | `public/assets/auri-owl.webp` (~25 KB) | `auri-owl.png` (~117 KB) | 339×328 | yes |
| Portrait (badge/header) | `public/assets/auri-portrait.webp` (~19 KB) | `auri-portrait.png` (~186 KB) | 472×472 | yes |

Moods today are CSS micro-motion on the still: idle breathe + blink
band, listening rings/rim glow, thinking pedestal shimmer, speaking
nod. Reduced-motion disables them. This is honest still-image motion,
not a rigged character.

## Later (planned — do not fake)
Layered Rive character, one file `public/assets/auri/auri.riv`,
state machine `AuriStates`, inputs `mood` (idle/listening/thinking/
speaking), `blink`, `reducedMotion`. Layer plan per state:

- **idle** — body, head, eyes-open, wings-rest, pedestal-glow
- **listening** — head-tilt, eyes-wide, ear-tufts-up, ring-pulse
- **thinking** — eyes-up, wing-tap, pedestal-shimmer
- **speaking** — beak open/close, head-nod, wing-gesture

Prerequisites before building it: layered source art matching the
approved photo look (the current crops are flat — they cannot be split
into believable layers), `@rive-app/react-canvas` (free), and phone +
desktop QA. Until then the WebP/PNG stays. No placeholder `.riv`, no
cartoon substitute.
