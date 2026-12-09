"use client";

// AURI WebGL diagnostic — standalone, zero interaction beyond opening the page.
// Every check uses plain canvas / fetch / THREE directly (no R3F), so a failure
// here isolates the device GPU/WebGL stack from the app's character code.
// App facts this mirrors (components/auri/AuriCharacter.tsx, AuriRiggedModel.tsx):
//   Canvas gl: { antialias: true, alpha: true, powerPreference: "low-power" }
//   Tone mapping: THREE.NeutralToneMapping, exposure 1.25
//   GLB: /auri/auri.glb (Draco) — decoder at /draco/ (draco_decoder.js + .wasm)
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

type Status = "PASS" | "FAIL" | "INFO" | "RUNNING";

type CheckResult = {
  id: string;
  label: string;
  status: Status;
  detail: string;
};

const TESTABLE_IDS = ["1", "2", "3", "4", "5", "7", "8", "9"];

const INITIAL: CheckResult[] = [
  { id: "1", label: "1. WebGL2RenderingContext present", status: "RUNNING", detail: "…" },
  { id: "2", label: "2. getContext('webgl2') — no attributes", status: "RUNNING", detail: "…" },
  { id: "3", label: "3. getContext('webgl2') — app attrs {antialias:true, alpha:true, powerPreference:'low-power'}", status: "RUNNING", detail: "…" },
  { id: "4", label: "4. getContext('webgl2') — minimal {antialias:false, alpha:false}", status: "RUNNING", detail: "…" },
  { id: "5", label: "5. getContext('webgl') — WebGL1", status: "RUNNING", detail: "…" },
  { id: "6", label: "6. GPU identity (WEBGL_debug_renderer_info)", status: "RUNNING", detail: "…" },
  { id: "7", label: "7. Fetch /auri/auri.glb", status: "RUNNING", detail: "…" },
  { id: "8", label: "8. Fetch Draco decoder (/draco/draco_decoder.js + .wasm)", status: "RUNNING", detail: "…" },
  { id: "9", label: "9. THREE.WebGLRenderer — app exact config + 1 frame", status: "RUNNING", detail: "…" },
  { id: "10", label: "10. Device / browser identity", status: "RUNNING", detail: "…" },
];

function freshCanvas(): HTMLCanvasElement {
  // A canvas keeps the FIRST context type/attrs it was created with, so every
  // context check gets its own canvas — reusing one would silently re-return
  // the earlier context and fake the later checks.
  return document.createElement("canvas");
}

function glVersion(gl: WebGLRenderingContext | WebGL2RenderingContext | null): string {
  if (!gl) return "null";
  try {
    return String(gl.getParameter(gl.VERSION) ?? "unknown");
  } catch {
    return "version unreadable";
  }
}

async function fetchBytes(url: string): Promise<{ status: number; bytes: number }> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return { status: res.status, bytes: 0 };
  const buf = await res.arrayBuffer();
  return { status: res.status, bytes: buf.byteLength };
}

export default function WebglDiagClient() {
  const [results, setResults] = useState<CheckResult[]>(INITIAL);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const update = (id: string, status: Status, detail: string) =>
      setResults((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status, detail } : r)),
      );

    (async () => {
      // 1 — WebGL2 constructor present
      const hasWebGL2 = typeof window.WebGL2RenderingContext !== "undefined";
      update(
        "1",
        hasWebGL2 ? "PASS" : "FAIL",
        hasWebGL2
          ? "WebGL2RenderingContext is defined."
          : "WebGL2RenderingContext is undefined — this browser has no WebGL2 API at all.",
      );

      // 2 — webgl2, no attributes
      let gl2: WebGL2RenderingContext | null = null;
      try {
        gl2 = freshCanvas().getContext("webgl2") as WebGL2RenderingContext | null;
        update(
          "2",
          gl2 ? "PASS" : "FAIL",
          gl2
            ? `Context created. ${glVersion(gl2)}`
            : "getContext('webgl2') returned null (no exception).",
        );
      } catch (e) {
        update("2", "FAIL", `getContext threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 3 — webgl2, the app's EXACT attributes
      let glApp: WebGL2RenderingContext | null = null;
      try {
        glApp = freshCanvas().getContext("webgl2", {
          antialias: true,
          alpha: true,
          powerPreference: "low-power",
        }) as WebGL2RenderingContext | null;
        update(
          "3",
          glApp ? "PASS" : "FAIL",
          glApp
            ? `Context created with app attrs. ${glVersion(glApp)}`
            : "getContext('webgl2', app attrs) returned null (no exception) — the app's exact config is refused on this device.",
        );
      } catch (e) {
        update("3", "FAIL", `getContext threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 4 — webgl2, minimal attributes
      try {
        const glMin = freshCanvas().getContext("webgl2", {
          antialias: false,
          alpha: false,
        }) as WebGL2RenderingContext | null;
        update(
          "4",
          glMin ? "PASS" : "FAIL",
          glMin
            ? `Context created. ${glVersion(glMin)}`
            : "getContext('webgl2', minimal attrs) returned null.",
        );
      } catch (e) {
        update("4", "FAIL", `getContext threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 5 — WebGL1
      try {
        const gl1 = freshCanvas().getContext("webgl") as WebGLRenderingContext | null;
        update(
          "5",
          gl1 ? "PASS" : "FAIL",
          gl1
            ? `Context created. ${glVersion(gl1)}`
            : "getContext('webgl') returned null.",
        );
      } catch (e) {
        update("5", "FAIL", `getContext threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 6 — GPU identity (informational, not pass/fail)
      try {
        const probe = gl2 ?? glApp ?? (freshCanvas().getContext("webgl2") as WebGL2RenderingContext | null);
        if (!probe) {
          update("6", "INFO", "No WebGL context available, so the GPU cannot be identified.");
        } else {
          const ext = probe.getExtension("WEBGL_debug_renderer_info") as
            | { UNMASKED_VENDOR_WEBGL: number; UNMASKED_RENDERER_WEBGL: number }
            | null;
          if (!ext) {
            update("6", "INFO", "WEBGL_debug_renderer_info extension unavailable (browser hides GPU identity).");
          } else {
            const vendor = String(probe.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? "unknown");
            const renderer = String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "unknown");
            update("6", "INFO", `Vendor: ${vendor} — Renderer: ${renderer}`);
          }
        }
      } catch (e) {
        update("6", "INFO", `Renderer info unreadable: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 7 — GLB fetch
      try {
        const { status, bytes } = await fetchBytes("/auri/auri.glb");
        update(
          "7",
          status === 200 && bytes > 0 ? "PASS" : "FAIL",
          status === 200
            ? `HTTP 200, ${bytes.toLocaleString()} bytes received (expected ~145,524).`
            : `HTTP ${status}, ${bytes.toLocaleString()} bytes.`,
        );
      } catch (e) {
        update("7", "FAIL", `Fetch threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 8 — Draco decoder JS + WASM (+ wrapper)
      try {
        const js = await fetchBytes("/draco/draco_decoder.js");
        const wasm = await fetchBytes("/draco/draco_decoder.wasm");
        const wrap = await fetchBytes("/draco/draco_wasm_wrapper.js");
        const ok = js.status === 200 && wasm.status === 200 && wrap.status === 200;
        update(
          "8",
          ok ? "PASS" : "FAIL",
          `draco_decoder.js HTTP ${js.status} (${js.bytes.toLocaleString()} B) · draco_decoder.wasm HTTP ${wasm.status} (${wasm.bytes.toLocaleString()} B) · draco_wasm_wrapper.js HTTP ${wrap.status} (${wrap.bytes.toLocaleString()} B).`,
        );
      } catch (e) {
        update("8", "FAIL", `Fetch threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 9 — THREE.WebGLRenderer, app exact config, one real frame
      try {
        const canvas = freshCanvas();
        const renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          alpha: true,
          powerPreference: "low-power",
        });
        renderer.toneMapping = THREE.NeutralToneMapping;
        renderer.toneMappingExposure = 1.25;
        const scene = new THREE.Scene();
        const geo = new THREE.BufferGeometry();
        geo.setAttribute(
          "position",
          new THREE.Float32BufferAttribute([0, 1, 0, -1, -1, 0, 1, -1, 0], 3),
        );
        scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xeab254 })));
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
        camera.position.set(0, 0.2, 10);
        renderer.render(scene, camera);
        const err = renderer.getContext().getError();
        const version = glVersion(renderer.getContext() as WebGL2RenderingContext);
        renderer.dispose();
        update(
          "9",
          err === 0 ? "PASS" : "FAIL",
          err === 0
            ? `Renderer created, 1 frame rendered, getError()=0. three r${THREE.REVISION}. ${version}`
            : `Frame rendered but getError()=${err}. three r${THREE.REVISION}.`,
        );
      } catch (e) {
        update("9", "FAIL", `THREE.WebGLRenderer threw: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 10 — device / browser identity (informational)
      try {
        const ua = navigator.userAgent;
        const ios = ua.match(/OS (\d+)_(\d+)(?:_(\d+))?/);
        const iosVer = ios ? `iOS ${ios[1]}.${ios[2]}${ios[3] ? `.${ios[3]}` : ""}` : "not iOS (or version unparseable)";
        const cores = typeof navigator.hardwareConcurrency === "number" ? String(navigator.hardwareConcurrency) : "n/a";
        const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
        update(
          "10",
          "INFO",
          `${iosVer} · CPU cores: ${cores} · deviceMemory: ${typeof mem === "number" ? `${mem} GB` : "n/a"} · UA: ${ua}`,
        );
      } catch (e) {
        update("10", "INFO", `Identity unreadable: ${e instanceof Error ? e.message : String(e)}`);
      }

      setDone(true);
    })();
  }, []);

  const testable = results.filter((r) => TESTABLE_IDS.includes(r.id));
  const passed = testable.filter((r) => r.status === "PASS").length;
  const failed = testable.filter((r) => r.status === "FAIL").length;
  const running = testable.some((r) => r.status === "RUNNING");
  const summary = running
    ? "Running checks…"
    : failed > 0
      ? `⚠ ${failed} CHECK${failed > 1 ? "S" : ""} FAILED — 3D cannot work here until the red line${failed > 1 ? "s are" : " is"} fixed.`
      : `✓ ALL ${passed} CHECKS PASSED — WebGL works on this device.`;

  const reportText = (): string => {
    const lines = [
      "AURI WebGL diagnostic",
      `URL: ${typeof window !== "undefined" ? window.location.href : ""}`,
      `Time: ${new Date().toISOString()}`,
      `Summary: ${passed}/${testable.length} PASS, ${failed} FAIL`,
      "",
      ...results.map((r) => `[${r.status}] ${r.label} — ${r.detail}`),
    ];
    return lines.join("\n");
  };

  const copyResults = async () => {
    const text = reportText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard API unavailable (older Safari / non-secure context) — fallback.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopied(true);
      } catch {
        setCopied(false);
      }
      document.body.removeChild(ta);
    }
    window.setTimeout(() => setCopied(false), 2500);
  };

  const badge = (s: Status) =>
    s === "PASS"
      ? { bg: "#14532d", fg: "#4ade80", text: "PASS" }
      : s === "FAIL"
        ? { bg: "#7f1d1d", fg: "#f87171", text: "FAIL" }
        : s === "INFO"
          ? { bg: "#1e3a5f", fg: "#93c5fd", text: "INFO" }
          : { bg: "#333333", fg: "#d4d4d4", text: "…" };

  return (
    <main
      style={{
        background: "#0f1113",
        color: "#f5f5f0",
        minHeight: "100vh",
        padding: "20px 18px 48px",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <h1 style={{ fontSize: 28, lineHeight: 1.2, margin: "8px 0 4px" }}>
          AURI WebGL Diagnostic
        </h1>
        <p style={{ fontSize: 16, color: "#a1a1aa", margin: "0 0 18px", lineHeight: 1.5 }}>
          Tests this device&apos;s real GPU / WebGL stack — the same steps the
          AURI 3D figure needs. Open in Safari on iPhone, wait for all checks,
          then screenshot this page.
        </p>

        <div
          style={{
            background: failed > 0 ? "#450a0a" : running ? "#1c1917" : "#052e16",
            border: `2px solid ${failed > 0 ? "#ef4444" : running ? "#57534e" : "#22c55e"}`,
            borderRadius: 12,
            padding: "16px 18px",
            fontSize: 21,
            fontWeight: 700,
            lineHeight: 1.35,
            marginBottom: 18,
          }}
        >
          {summary}
          {!running && (
            <div style={{ fontSize: 16, fontWeight: 400, marginTop: 6, color: "#d4d4d4" }}>
              {passed}/{testable.length} checks passed · {failed} failed
              {done ? ` · completed ${new Date().toLocaleTimeString()}` : ""}
            </div>
          )}
        </div>

        <div style={{ marginBottom: 20 }}>
          {results.map((r) => {
            const b = badge(r.status);
            return (
              <div
                key={r.id}
                style={{
                  borderBottom: "1px solid #2a2d31",
                  padding: "15px 2px",
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <span
                    style={{
                      background: b.bg,
                      color: b.fg,
                      fontSize: 15,
                      fontWeight: 800,
                      borderRadius: 6,
                      padding: "3px 9px",
                      flexShrink: 0,
                      marginTop: 2,
                    }}
                  >
                    {b.text}
                  </span>
                  <span style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3 }}>
                    {r.label}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 15,
                    lineHeight: 1.5,
                    color: "#d4d4d4",
                    marginTop: 8,
                    paddingLeft: 2,
                    wordBreak: "break-word",
                  }}
                >
                  {r.detail}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={copyResults}
          disabled={!done}
          style={{
            width: "100%",
            background: done ? "#c49a3f" : "#3f3f46",
            color: "#111111",
            border: "none",
            borderRadius: 12,
            padding: "16px 22px",
            fontSize: 19,
            fontWeight: 800,
            cursor: done ? "pointer" : "default",
          }}
        >
          {copied ? "✓ Copied — paste it anywhere" : "Copy results"}
        </button>
        <p style={{ fontSize: 14, color: "#a1a1aa", marginTop: 12, lineHeight: 1.5 }}>
          If any line is red, that is where 3D breaks on this phone. If every
          line is green, WebGL works here and the AURI problem lies elsewhere.
        </p>
      </div>
    </main>
  );
}
