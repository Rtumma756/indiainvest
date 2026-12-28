import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Flat config (Dec 25, 2026): `next lint` was removed in Next 16, so
// `npm run lint` now runs ESLint directly with the Next.js rulesets.
//
// The four React Compiler rules below ship as errors in
// eslint-config-next 16. On first run they flagged 29 pre-existing,
// intentional patterns in this codebase: SSR-safe localStorage
// hydration and mounted flags (set-state-in-effect), latest-ref
// writes read by the Auri animation loops (refs), the deep-link
// effect (immutability), and one hand-memoized callback
// (preserve-manual-memoization). Refactoring those touches voice,
// Auri and hydration behaviour and needs its own UAT round, so they
// are downgraded to warnings — still reported on every lint run,
// not silenced — until that refactor is scheduled. New code should
// not add to the count. (Dec 26-28, 2026 cleanups: 31 -> 22 -> 19 ->
// 16 -> 12 warnings; the safe fixes landed, the remaining 12 are the
// intentional patterns above — see docs/LINT-WARNINGS-2026-12-26.md,
// docs/LINT-HYDRATION-2026-12-26.md and
// docs/LINT-16-TO-12-2026-12-28.md.)
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      // `_`-prefixed args/vars are deliberate (e.g. genie-live
      // end(_reason) keeps its call-site API).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored third-party bundles served as static files (Draco
    // decoder) — not our code.
    "public/draco/**",
    // Historical QA probe scripts kept as evidence under docs/ — not
    // shipped app code.
    "docs/**",
  ]),
]);

export default eslintConfig;
