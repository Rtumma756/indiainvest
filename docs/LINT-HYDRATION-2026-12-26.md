# IndiaInvest/Auri — lint hydration round (Dec 26, 2026, later)

Preview/local only. NOT promoted. No migration, no spending, no
sending. Beta / paper-only / never-advice labels intact; signal
logic, Talk/voice and CSP untouched. No rule disabled, downgraded
or silenced — `eslint.config.mjs` changed only in the count comment.

- Base: `origin/main` @ `901d937` (22 warnings, 0 errors)
- Branch: `indiainvest-lint-hydration-20261226`

## Fixed (22 -> 19, all `react-hooks/set-state-in-effect` 17 -> 14)

React's recommended hydration pattern, `useSyncExternalStore` with a
server snapshot equal to the old initial state, so server HTML and
the first client render agree exactly as before and the client
value lands right after hydration — the same value the mount
effect used to set, one render earlier, nothing else changed:

1. Saved language (`components/LanguageProvider.tsx` +
   new `lib/use-saved-lang.ts`): server snapshot `DEFAULT_LANG`,
   client snapshot the validated localStorage value; an explicit
   pick still overrides for the session and persists as before.
2. Saved language in the stale-tab banner
   (`components/StaleTabBanner.tsx`): same hook; the version-check
   effect is unchanged.
3. Lookdev `mounted` flag (`app/auri-lookdev/page.tsx`, sandbox
   route): server snapshot `false`, client snapshot `true`.

## Left, deliberately (19) — audit classification

`set-state-in-effect` (14):

- SSR-safe localStorage hydration of array/object state, where a
  `useSyncExternalStore` snapshot would need a cached-parse layer
  and an override-state refactor for every later edit:
  auri-history, compare symbols, paper/rules/theses/watchlists
  load (`app/app/page.tsx`), premarket history
  (`components/PremarketCard.tsx`).
- Data-fetch effects that reset/flag loading before an async
  fetch: initial `loadData()`, fundamentals resets in
  Research/Health/Compare views, compare-stats pruning
  (`app/app/page.tsx`). Deriving these from a fetch key is a
  behaviour-risk refactor of stale-data handling.
- Deep-link resolution effect and the GTT paper-exit effect on
  price refresh (`app/app/page.tsx`) — the latter is paper/signal
  logic, out of scope.
- Client-only timestamp in Today's Market Summary
  (`app/app/page.tsx`) — a snapshot would need a cached Date;
  per-mount freshness is the current behaviour.
- Lookdev `motionOk` gate (`app/auri-lookdev/page.tsx`) — the
  effect must clear the reduce-motion attribute BEFORE the
  character mounts; a client snapshot would mount it first.
- Auri canvas-failure fallback `setFailed(true)`
  (`components/auri/AuriCharacter.tsx`) — set from a catch inside
  the mount effect; restructuring risks the SVG fallback path.

`refs` (5): latest-ref writes read by the Auri animation loops
(`components/Auri.tsx`, `components/auri/AuriCharacter.tsx` x2,
`app/auri-lookdev/page.tsx` x2). Moving them into effects makes
the loop read one-frame-stale state; that trade-off belongs to an
Auri UAT round.

## Residuals / still owed (unchanged)

- Real iPhone mic / Talk proof — not claimed.
- TE/GU legal copy review, SEBI posture, master-brand rename.
- The 19 warnings above, until a dedicated hydration/Auri
  refactor round with its own UAT.
- Independent tester verdict + Rakesh's separate approval before
  any promotion. This branch is Preview-only.
