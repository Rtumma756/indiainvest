# IndiaInvest/Auri — lint warnings cleanup (Dec 26, 2026)

Preview/local only. NOT promoted. No migration, no spending, no sending.
Beta / paper-only / never-advice labels intact; Genie Talk-only unchanged;
signal logic, Talk/voice and CSP untouched. No rule was disabled, downgraded
or silenced to reach the new count — `eslint.config.mjs` changed only in a
comment recording the new count.

- Base: `origin/main` @ `3445dd9` (rename + lint-config + CSP, promoted Dec 25)
- Branch: `lint-warnings-20261226`
- Code commit: `9f214cc`
- Preview: https://indiainvest-apy94k2wc-rtumma756.vercel.app (deployment `dpl_6norZjaiNsQGpbJe5KMSW3M9TCBf`, target null = Preview, READY; packet commit after it is docs-only, code identical)

## Warnings before → after

| Rule | Before | After | Δ |
| --- | ---: | ---: | ---: |
| `react-hooks/set-state-in-effect` | 22 | 17 | −5 |
| `react-hooks/refs` | 5 | 5 | 0 |
| `@typescript-eslint/no-unused-vars` | 2 | 0 | −2 |
| `react-hooks/immutability` | 1 | 0 | −1 |
| `react-hooks/preserve-manual-memoization` | 1 | 0 | −1 |
| **Total (0 errors both runs)** | **31** | **22** | **−9** |

Verified with `npm run lint` (`eslint .`) on a clean `npm ci` install,
before and after, same config rules both times.

## Fixed (9)

1. **Unused `activeGroupDef` / `goGroup`** (`app/app/page.tsx`, 2 ×
   `no-unused-vars`). `goGroup` was the only reader of the `groupView`
   state, so that dead state and its sync effect were removed with it
   (also −1 `set-state-in-effect`). The `NAV_GROUPS` / `GROUP_OF_VIEW`
   tables were kept: the regression suite guards them as product shape
   (`nav-five-groups`, `nav-phealth-results` — deleting the tables failed
   152/154, so they were restored). `activeGroupDef` is now actually used:
   exposed as `data-active-group` on the app root for UAT, no visual or
   copy change.
2. **`immutability`** — the deep-link effect referenced `setDetail` before
   its `useState` declaration. Declaration moved above the effect; same
   initial value, same hook behaviour every render.
3. **`preserve-manual-memoization`** — `handleAuriQuery`'s inferred
   dependency `setDetail` added to its `useCallback` deps. A state setter
   is stable, so the callback identity/behaviour is unchanged.
4. **Prop-sync effects → render adjustment** (React's recommended pattern
   for state that follows a prop; −4 `set-state-in-effect`). Each removes
   one stale committed frame, nothing else:
   - `AuriSipCard` follows new SIP params (`components/AuriShell.tsx`);
     field edits don't change `initial`, so edits are still kept.
   - `BacktestView` follows `initialSymbol` (Genie/deep-link landing).
   - `WatchlistsView` keeps `activeId` valid on create/delete.
   - `Auri` happy-flash expiry reset on state change
     (`components/Auri.tsx`); the `HAPPY_MS` timer effect is unchanged.

## Left, deliberately (22)

These are the intentional patterns already documented in
`eslint.config.mjs` (downgraded to warnings Dec 25, still reported every
run). Fixing them means refactoring hydration, the Auri animation loops,
or data-fetch state — each needs its own UAT round, and several sit in
areas this round was told not to touch (signal/paper logic, voice-adjacent
Auri state). They are listed, not hidden:

`set-state-in-effect` (17):

- SSR-safe localStorage hydration (server HTML and first client render
  must agree): auri-history, compare symbols, paper/rules/theses/
  watchlists load (`app/app/page.tsx`), saved language
  (`components/LanguageProvider.tsx`, `components/StaleTabBanner.tsx`),
  premarket history (`components/PremarketCard.tsx`), client-only
  timestamp in Today's Market Summary, lookdev `mounted` / `motionOk`
  gates (`app/auri-lookdev/page.tsx`, sandbox route, not product UI).
- Data-fetch effects that reset/flag loading before an async fetch:
  initial `loadData()`, fundamentals resets in Research/Health/Compare
  views, compare-stats pruning (`app/app/page.tsx`). Deriving these from
  a fetch key is a behaviour-risk refactor of stale-data handling.
- Deep-link resolution effect (opens the detail modal once the stock
  loads) and the GTT paper-exit effect on price refresh — the latter is
  paper/signal logic, out of scope for this round.
- Auri canvas-failure fallback `setFailed(true)`
  (`components/auri/AuriCharacter.tsx`) — set from a catch inside the
  mount effect; restructuring risks the SVG fallback path.

`refs` (5): latest-ref writes read by the Auri animation loops
(`components/Auri.tsx`, `components/auri/AuriCharacter.tsx` ×2,
`app/auri-lookdev/page.tsx` ×2). Moving them into effects makes the loop
read one-frame-stale state; that trade-off belongs to an Auri UAT round,
per the Dec 25 config note.

## Verification (builder, local)

- `npm run lint`: 0 errors, 22 warnings (was 0 / 31)
- `npx tsc --noEmit`: pass
- `npm run build`: pass (Next 16.4.6, all routes dynamic as before)
- Regression: 154 passed, 0 failed
- Auri intent: 81 passed, 0 failed
- Genie voice: 85 passed, 0 failed
- Signal math: 45 passed, 0 failed
- Security audit (extra): 57 passed, 0 failed locally; 75 passed, 0 failed
  with live probes against the Preview (`BASE_URL` set)
- Preview smoke: `/` 200 and `/app` 200; Beta, paper-only and
  never-advice labels present in served HTML; `data-active-group="home"`
  on the app root

## Residuals / still owed (unchanged by this round)

- Real iPhone mic / Talk proof — not claimed.
- TE/GU legal copy review, SEBI posture, master-brand rename — still owed.
- The 22 remaining warnings above, until a dedicated hydration/Auri
  refactor round with its own UAT.
- Independent tester verdict + Rakesh's separate approval before any
  promotion. This branch is Preview-only.
