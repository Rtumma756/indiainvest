// app/auri-v3-preview/page.tsx — AURI Phase 3 redesign, Phase 1 diagnostic.
//
// Standalone diagnostic page for the new v3 rigged GLB (public/auri/auri-v3.glb).
// Loads the model with the fix8 stage lighting, plays each of the 11 clips on
// demand, and shows a readout line INCLUDING A FRAME COUNTER (proves the
// animation loop actually advances — the live-vs-lab lesson: a lab-only pass
// is not a pass).
//
// Diagnostic-only, reachable ONLY by direct URL (/auri-v3-preview). No links
// to it from any production UI; no app code reads it. Do NOT merge into the
// hero or wire to Genie — that is Phase 2/3 work.
//
// Query params for scripted screenshots: ?clip=<name> &view=front|side
// Headless probe hook (this page only): window.__AURI_V3_PROBE__
//   { clips, morphs, play(name), get frame(), get clip(), get mixerTime() }

"use client";

import { useEffect, useRef, useState } from "react";

const GLB_URL = "/auri/auri-v3.glb";
const DRACO_PATH = "/draco/";

const CLIPS = [
  { name: "idle", label: "Idle", loop: true },
  { name: "greeting", label: "Greeting", loop: false },
  { name: "listening", label: "Listening", loop: true },
  { name: "thinking", label: "Thinking", loop: true },
  { name: "researching", label: "Researching", loop: true },
  { name: "speaking", label: "Speaking", loop: true },
  { name: "positive", label: "Positive", loop: false },
  { name: "negative", label: "Negative", loop: false },
  { name: "explaining", label: "Explaining", loop: true },
  { name: "error", label: "Error", loop: false },
  { name: "goodbye", label: "Goodbye", loop: false },
] as const;
type ClipName = (typeof CLIPS)[number]["name"];
const LOOP_CLIPS: Set<ClipName> = new Set(
  CLIPS.filter((c) => c.loop).map((c) => c.name),
);

export default function AuriV3PreviewPage() {
  // States start at FIXED defaults that match the SSR render exactly
  // ("idle"/"front"). The URL params are applied in a mount effect below
  // (client-only) — reading them into the initial state caused a
  // hydration split: the SSR HTML renders Idle pressed while the client
  // plays the ?clip= clip, and the Idle button's pressed attribute was
  // left stale. The refs are the source of truth for playback; the
  // states only mirror them for the button highlights (synced in play()
  // and in the tick's 4 Hz readout block).
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState("Loading auri-v3.glb…");
  const [clip, setClip] = useState<ClipName>("idle");
  const [view, setView] = useState<"front" | "side">("front");
  const [motion, setMotion] = useState(true); // float + turntable (fix8 stage)
  const [readout, setReadout] = useState("—");
  const clipRef = useRef<ClipName>("idle");
  const viewRef = useRef<"front" | "side">("front");
  const motionRef = useRef(true);
  const playRef = useRef<(name: ClipName) => void>(() => {});

  // Client-only URL sync (?clip=<name>&view=front|side), before the
  // model effect below so the initial play() uses the URL clip.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("clip");
    if (c && CLIPS.some((x) => x.name === c)) {
      clipRef.current = c as ClipName;
      setClip(c as ClipName);
    }
    if (q.get("view") === "side") {
      viewRef.current = "side";
      setView("side");
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let cancelled = false;
    let raf = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let mixer: import("three").AnimationMixer | null = null;
    let model: import("three").Group | null = null;
    let actions: Record<string, import("three").AnimationAction> = {};
    let THREE: typeof import("three") | null = null;
    // NOTE: no IntersectionObserver pause here, unlike the production
    // hero and the lookdev page. This is a DIAGNOSTIC page: the frame
    // counter must advance whenever the tab is open, even if the stage
    // is below the fold — otherwise the counter (the whole point of
    // the page) freezes exactly when nobody is watching it. rAF
    // already stops when the tab is hidden, so no extra gating.
    let frames = 0;
    let lastFpsAt = performance.now();
    let fps = 0;
    let framesAtFps = 0;

    const onLost = (e: Event) => {
      e.preventDefault();
      setStatus("WebGL context lost — reload the page.");
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const play = (name: ClipName) => {
      if (!mixer || !actions[name] || !THREE) return;
      const prev = actions[clipRef.current];
      if (prev && prev !== actions[name]) prev.fadeOut(0.15);
      const next = actions[name];
      next.reset();
      next.setLoop(
        LOOP_CLIPS.has(name) ? THREE.LoopRepeat : THREE.LoopOnce,
        Infinity,
      );
      next.clampWhenFinished = !LOOP_CLIPS.has(name);
      next.fadeIn(0.15).play();
      clipRef.current = name;
      setClip(name);
    };
    playRef.current = play;

    (async () => {
      THREE = await import("three");
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const { DRACOLoader } = await import("three/addons/loaders/DRACOLoader.js");
      if (cancelled) return;
      const isSmall = window.innerWidth < 768;
      const dpr = Math.min(window.devicePixelRatio || 1, isSmall ? 1.5 : 2);
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
      });
      renderer.setPixelRatio(dpr);
      renderer.setSize(480, 480, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x111b2c);
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      const setCamera = (v: "front" | "side") => {
        if (v === "front") camera.position.set(0, 0.2, 9.7);
        else camera.position.set(9.7, 0.2, 0);
        camera.lookAt(0, 0.05, 0);
      };
      setCamera(viewRef.current);

      // fix8 stage lighting (components/auri/AuriScene.tsx).
      scene.add(new THREE.AmbientLight(0xffffff, 0.4));
      const key = new THREE.DirectionalLight(0xfff2dd, 1.7);
      key.position.set(3, 4, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xa9d6b5, 1.0);
      rim.position.set(-4, 2, -3);
      scene.add(rim);
      const f1 = new THREE.DirectionalLight(0xffffff, 0.35);
      f1.position.set(-2, -1, 4);
      scene.add(f1);
      const f2 = new THREE.DirectionalLight(0xfff6e8, 0.5);
      f2.position.set(4, -0.5, -2);
      scene.add(f2);
      const f3 = new THREE.DirectionalLight(0xfff6e8, 0.2);
      f3.position.set(0, -3, 4);
      scene.add(f3);

      const loader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath(DRACO_PATH);
      loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(GLB_URL);
      if (cancelled) return;
      model = gltf.scene;
      scene.add(model);

      // Morph inventory (eyes 5+5, mouth 12 = 22).
      let morphTotal = 0;
      const morphNames: Record<string, string[]> = {};
      model.traverse((o) => {
        const mesh = o as import("three").Mesh;
        if (mesh.isMesh && mesh.morphTargetDictionary) {
          morphNames[o.name] = Object.keys(mesh.morphTargetDictionary);
          morphTotal += morphNames[o.name].length;
        }
      });

      mixer = new THREE.AnimationMixer(model);
      for (const a of gltf.animations) actions[a.name] = mixer.clipAction(a);
      mixer.addEventListener("finished", () => {
        // One-shots return to idle when they end.
        if (!LOOP_CLIPS.has(clipRef.current)) play("idle");
      });
      const clipNames = gltf.animations.map((a) => a.name).join(", ");
      setStatus(
        `Loaded auri-v3.glb — ${gltf.animations.length} clips (${clipNames}) · ${morphTotal} morphs`,
      );

      // Headless probe hook (this page only, never the product).
      (window as unknown as { __AURI_V3_PROBE__?: unknown }).__AURI_V3_PROBE__ = {
        clips: gltf.animations.map((a) => a.name),
        morphs: morphNames,
        play: (n: string) => {
          if (CLIPS.some((c) => c.name === n)) play(n as ClipName);
        },
        get frame() {
          return frames;
        },
        get clip() {
          return clipRef.current;
        },
        get mixerTime() {
          return mixer ? mixer.time : 0;
        },
      };

      play(clipRef.current);
      let last = performance.now();
      let elapsed = 0;
      let lastReadout = 0;
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (!renderer || !model || !mixer) return;
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        elapsed += dt;
        frames += 1;
        framesAtFps += 1;
        if (now - lastFpsAt >= 1000) {
          fps = Math.round((framesAtFps * 1000) / (now - lastFpsAt));
          framesAtFps = 0;
          lastFpsAt = now;
        }
        mixer.update(dt);
        // fix8 stage motion: float ±0.2 u, turntable ±12°.
        if (motionRef.current) {
          model.position.y = 0.2 * Math.sin(elapsed * Math.PI * 2 * 0.45);
          model.rotation.y = ((12 * Math.PI) / 180) * Math.sin(elapsed * Math.PI * 2 * 0.05);
        } else {
          model.position.y = 0;
          model.rotation.y = 0;
        }
        setCamera(viewRef.current);
        renderer.render(scene, camera);
        // Readout at 4 Hz — the frame counter must visibly advance.
        // Also re-sync the button highlights from the refs here: the
        // refs are the playback source of truth, and this guarantees
        // the highlight can never disagree with the playing clip.
        if (now - lastReadout >= 250) {
          lastReadout = now;
          setClip(clipRef.current);
          setView(viewRef.current);
          setMotion(motionRef.current);
          setReadout(
            `clip: ${clipRef.current} · frame: ${frames} · fps: ${fps} · mixer: ${mixer.time.toFixed(2)}s · clips: ${gltf.animations.length} · morphs: ${morphTotal} · float/turntable: ${motionRef.current ? "on" : "off"}`,
          );
        }
      };
      raf = requestAnimationFrame(tick);
    })().catch((e) => {
      if (!cancelled) setStatus(`Failed to load auri-v3.glb: ${String(e?.message ?? e)}`);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      mixer?.stopAllAction();
      renderer?.dispose();
      delete (window as unknown as { __AURI_V3_PROBE__?: unknown }).__AURI_V3_PROBE__;
    };
    // Rebuild only once; clip/view/motion are refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const btn = (active: boolean): React.CSSProperties => ({
    padding: "6px 12px",
    borderRadius: 999,
    border: `1px solid ${active ? "#D8AD62" : "rgba(245,244,240,0.3)"}`,
    background: active ? "#D8AD62" : "transparent",
    color: active ? "#111B2C" : "#F5F4F0",
    fontSize: 13,
    fontWeight: active ? 700 : 400,
    cursor: "pointer",
  });

  return (
    <main
      style={{
        background: "#111B2C",
        color: "#F5F4F0",
        minHeight: "100vh",
        padding: "24px 16px 48px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <p style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: "#D8AD62", margin: 0 }}>
          Phase 3 redesign · Phase 1 · Diagnostic only
        </p>
        <h1 style={{ fontSize: 26, margin: "6px 0 4px" }}>AURI v3 preview</h1>
        <p style={{ color: "rgba(245,244,240,0.65)", fontSize: 14, margin: "0 0 8px", maxWidth: 640 }}>
          New rigged model (<code>public/auri/auri-v3.glb</code>) under the fix8 stage lighting.
          Pick a clip to play it. Diagnostic-only — not linked from production UI, not wired to Genie.
        </p>
        <p style={{ color: "rgba(245,244,240,0.65)", fontSize: 13, margin: "0 0 20px" }}>{status}</p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          {CLIPS.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => playRef.current(c.name)}
              aria-pressed={clip === c.name}
              style={btn(clip === c.name)}
            >
              {c.label}
              {c.loop ? "" : " · once"}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, alignItems: "center" }}>
          <button type="button" onClick={() => { viewRef.current = "front"; setView("front"); }} aria-pressed={view === "front"} style={btn(view === "front")}>
            Front
          </button>
          <button type="button" onClick={() => { viewRef.current = "side"; setView("side"); }} aria-pressed={view === "side"} style={btn(view === "side")}>
            Side
          </button>
          <span style={{ width: 16 }} />
          <button type="button" onClick={() => { const next = !motion; motionRef.current = next; setMotion(next); }} aria-pressed={motion} style={btn(motion)}>
            Float + turntable {motion ? "on" : "off"}
          </button>
        </div>

        <p
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: 13,
            background: "rgba(245,244,240,0.07)",
            padding: "10px 12px",
            borderRadius: 8,
            margin: "12px 0",
          }}
        >
          {readout}
        </p>

        <figure style={{ margin: 0 }}>
          <div ref={wrapRef} style={{ width: 480, height: 480, maxWidth: "100%" }}>
            <canvas ref={canvasRef} width={480} height={480} style={{ width: "100%", height: "auto", display: "block" }} />
          </div>
          <figcaption style={{ color: "rgba(245,244,240,0.65)", fontSize: 12, marginTop: 8 }}>
            480px stage · fix8 lighting · fov 34, z 9.7 · frame counter above must keep advancing while a clip plays
          </figcaption>
        </figure>
      </div>
    </main>
  );
}
