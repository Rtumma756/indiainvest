import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    // AURI bundle trim (Phase 3, Dec 9, 2026): the bare `three`
    // specifier resolves to the generated minimal barrel
    // (lib/three-minimal.js — see
    // docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs), which
    // re-exports only the 82 names this app uses at runtime. The
    // stock three.module.js bundles the WebGPU renderer, the TSL/node
    // system, audio, sprites, LOD and Raycaster — none of which AURI
    // uses — and Turbopack cannot tree-shake that single-module build
    // (measured: named imports still shipped the full 188 KB gzip
    // chunk). The barrel keeps one three instance for every consumer
    // (GLTFLoader, the AURI stage, the lookdev page), so instanceof
    // checks still hold. Regenerate the barrel after any three
    // upgrade or new three import.
    resolveAlias: {
      three: "./lib/three-minimal.js",
    },
  },
};

export default nextConfig;
