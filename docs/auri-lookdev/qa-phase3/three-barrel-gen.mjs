// Generates lib/three-minimal.js — a minimal re-export barrel for
// `three` covering exactly the names this app uses at runtime, so the
// bundler (via next.config turbopack.resolveAlias) includes only the
// closure of those modules instead of the whole three.module.js
// (which in r187 bundles the WebGPU renderer, the TSL/node system,
// audio, sprites, LOD, Raycaster, … — none of which AURI uses).
//
// The barrel is generated, not hand-written: the name→file map comes
// from three/src/Three.js + Three.Core.js, and the needed names come
// from every real consumer in the repo (GLTFLoader, DRACOLoader,
// BufferGeometryUtils, SkeletonUtils, the AURI files, and the old
// lookdev page's procedural model which takes THREE as a parameter).
// Re-run after any three upgrade or any new three import:
//   node docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs
// It fails loudly on any name it cannot map — never silently drop one.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const THREE_SRC = resolve(ROOT, "node_modules/three/src");

const read = (p) => readFileSync(p, "utf8");

// --- 1. name -> src file map, from Three.js + Three.Core.js --------
const nameToFile = new Map(); // name -> './rel/path.js'
const seenFiles = new Set();

function parseExportList(listSrc, fromFile) {
  // "A, B as C, D" -> [{exported:'A',local:'A'},{exported:'C',local:'B'},...]
  const out = [];
  for (const part of listSrc.split(",")) {
    const p = part.trim().replace(/^type\s+/, "");
    if (!p) continue;
    const m = p.match(/^(\w+)(?:\s+as\s+(\w+))?$/);
    if (!m) throw new Error(`unparsable export item "${p}" in ${fromFile}`);
    out.push({ local: m[1], exported: m[2] ?? m[1] });
  }
  return out;
}

function parseFileExports(fileAbs) {
  // Returns [{local, exported}] declared/exported by this file.
  const src = read(fileAbs);
  const out = [];
  const re = /export\s+(?:\{([^}]*)\}\s*(?:from\s*['"]([^'"]+)['"])?|(\*)\s*from\s*['"]([^'"]+)['"]|(?:class|function|const|let|var)\s+(\w+))/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m[1] !== undefined) {
      if (m[2]) {
        // export { A, B } from './x.js' — a re-export; resolve target.
        const target = resolve(dirname(fileAbs), m[2]);
        for (const e of parseExportList(m[1], fileAbs)) {
          out.push({ ...e, fromFile: target });
        }
      } else {
        for (const e of parseExportList(m[1], fileAbs)) out.push({ ...e, fromFile: fileAbs });
      }
    } else if (m[3] === "*") {
      const target = resolve(dirname(fileAbs), m[4]);
      // Pass entries through unchanged: each already carries its true
      // origin file. (Do NOT overwrite fromFile with the star target —
      // that maps every name to the barrel file itself.)
      for (const e of parseFileExports(target)) out.push(e);
    } else if (m[5]) {
      out.push({ local: m[5], exported: m[5], fromFile: fileAbs });
    }
  }
  return out;
}

function addBarrelFile(rel) {
  const abs = resolve(THREE_SRC, rel);
  if (seenFiles.has(abs)) return;
  seenFiles.add(abs);
  for (const e of parseFileExports(abs)) {
    const fromRel = "./" + e.fromFile.replace(THREE_SRC + "/", "");
    if (fromRel.startsWith("./.") || fromRel.includes("..")) {
      throw new Error(`[barrel] export ${e.exported} resolves outside three/src: ${e.fromFile}`);
    }
    if (nameToFile.has(e.exported) && nameToFile.get(e.exported) !== fromRel) {
      console.warn(`[barrel] ${e.exported} exported by both ${nameToFile.get(e.exported)} and ${fromRel} — keeping first`);
      continue;
    }
    nameToFile.set(e.exported, fromRel);
  }
}

addBarrelFile("Three.js");
addBarrelFile("Three.Core.js");

// --- 2. needed names, from every real consumer ----------------------
const needed = new Set();

function addNamedImports(fileAbs, scanNamespace) {
  const src = read(fileAbs);
  const re = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]three['"]/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    for (const e of parseExportList(m[1], fileAbs)) needed.add(e.local);
  }
  if (!scanNamespace) return;
  // Namespace usage: THREE.Foo (the lookdev procedural model takes
  // THREE as a parameter). Only for app files — three's own sources
  // mention THREE.Foo in error-message strings, which are not imports.
  const ns = /THREE\.(\w+)/g;
  while ((m = ns.exec(src)) !== null) needed.add(m[1]);
}

const consumers = [
  // three's own loaders/utils: named imports only, no namespace scan
  // (their sources mention THREE.Foo in error strings, not imports).
  "node_modules/three/examples/jsm/loaders/GLTFLoader.js",
  "node_modules/three/examples/jsm/loaders/DRACOLoader.js",
  "node_modules/three/examples/jsm/utils/BufferGeometryUtils.js",
  "node_modules/three/examples/jsm/utils/SkeletonUtils.js",
];
for (const c of consumers) addNamedImports(resolve(ROOT, c), false);
const appConsumers = [
  "components/auri/AuriRiggedModel.tsx",
  "components/auri/AuriScene.tsx",
  "components/auri/AuriAnimationController.ts",
  "components/auri/AuriCharacter.tsx",
  "components/AuriModel.ts",
  "app/auri-lookdev/page.tsx",
];
for (const c of appConsumers) addNamedImports(resolve(ROOT, c), true);

// --- 3. map, fail loudly on anything unmapped -----------------------
const missing = [...needed].filter((n) => !nameToFile.has(n));
if (missing.length) {
  console.error(`[barrel] UNMAPPED three names: ${missing.sort().join(", ")}`);
  process.exit(1);
}

// --- 4. emit the barrel ----------------------------------------------
const byFile = new Map(); // file -> names[]
for (const n of [...needed].sort()) {
  const f = nameToFile.get(n);
  if (!byFile.has(f)) byFile.set(f, []);
  byFile.get(f).push(n);
}

const lines = [
  "// lib/three-minimal.js — GENERATED by",
  "// docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs — do not edit by hand.",
  "//",
  "// Minimal re-export barrel for `three`: only the names this app uses",
  "// at runtime (AURI scene + GLTF/DRACO loaders + the old lookdev",
  "// procedural model). next.config turbopack.resolveAlias maps the bare",
  "// `three` specifier to this file, so the bundler includes only the",
  "// closure of these modules instead of the whole three.module.js",
  "// (r187 bundles WebGPURenderer, the TSL/node system, audio, sprites,",
  "// LOD, Raycaster, … — none of which AURI uses).",
  "//",
  `// three 0.187.0 — ${needed.size} names from ${byFile.size} src modules.`,
  "",
];
for (const f of [...byFile.keys()].sort()) {
  lines.push(`export { ${byFile.get(f).join(", ")} } from "three/src/${f.slice(2)}";`);
}
lines.push("");
writeFileSync(resolve(ROOT, "lib/three-minimal.js"), lines.join("\n"));
console.log(`[barrel] wrote lib/three-minimal.js — ${needed.size} names, ${byFile.size} src modules`);
