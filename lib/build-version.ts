/**
 * Build identity for stale-tab detection (Dec 20, 2026).
 * Bump this AND public/version.json together on every deploy that
 * changes client JS — an already-open tab keeps running old JS and
 * the banner (components/StaleTabBanner.tsx) prompts a refresh when
 * the served version.json no longer matches the tab's build.
 * scripts/regression-smoke.mjs pins the two values equal.
 */
export const BUILD_ID = "2026-12-24-market-summary-rename-1";
