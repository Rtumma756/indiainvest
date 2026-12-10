// components/auri/AuriScene.tsx — plain-three.js stage (Phase 3 bundle
// trim: @react-three/fiber is gone; this is a class, not a React
// component). Owns the WebGLRenderer, camera, lights, procedural
// particles, the GLB load and the render loop. No Genie imports — the
// controller is the only bridge, and it speaks only the event bus
// (lib/auri-events.ts).
//
// Lighting is stage-owned, carried from Phase 1 (Auri.tsx) and
// rebalanced in fix8 (Dec 9, 2026): ambient cut 1.9 → 0.7 and
// exposure 1.25 → 1.0 so the ceramic shades instead of washing to
// uniform cream; rim is leaf-green #A9D6B5, echoing the hero's green
// end. Dot-nodes and orbital teal particles stay procedural here —
// they are not in the GLB (RIG-NOTES).
//
// Named three imports only — `import * as THREE` blocks the
// tree-shaker and pulls the whole three module into the lazy chunk.

import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  NeutralToneMapping,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
  type Material,
} from "three";
import { loadAuriRig, type AuriRigLoad } from "./AuriRiggedModel";
import {
  AuriAnimationController,
  type AuriRigHandles,
} from "./AuriAnimationController";
import type { AuriState } from "../../lib/auri";

// Palette (same design-lock values as Phase 1 — inlined here so the
// new chunk never pulls in the superseded AuriModel.ts module).
const GOLD = 0xc49a3f;
const TEAL = 0x79d6cc;

export interface AuriStageOptions {
  /** Element the renderer canvas is appended to. */
  container: HTMLElement;
  /** Stage size in px (square). */
  size: number;
  /** Device-pixel-ratio cap (1.5 small screens, 2 desktop). */
  dpr: number;
  /** Initial prop state (the floor the controller starts on). */
  propState: AuriState;
  /** Fires once, after the first rendered frame with the model. */
  onFirstFrame: () => void;
  /** Lookdev probe only — GenieFace never passes this. */
  onController?: (c: AuriAnimationController | null) => void;
  /** A lost WebGL context or a GLB-load failure falls back to the
   *  SVG tier — never a black box. */
  onStageFailed: () => void;
}

/** Orbital particles: gold + teal, capped at 40 (Phase 1 count).
 *  Opacity/speed follow the controller (idle 0.5, thinking 0.7,
 *  success burst). */
class AuriParticles {
  readonly points: Points;
  private readonly geometry: BufferGeometry;
  private readonly material: PointsMaterial;

  constructor() {
    const COUNT = 40;
    const pos = new Float32Array(COUNT * 3);
    const col = new Float32Array(COUNT * 3);
    const gold = new Color(GOLD);
    const teal = new Color(TEAL);
    for (let i = 0; i < COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      // Orbit radius 1.8–2.5 u (fix8 iter3): the 2.3–3.0 u ring sat
      // mostly outside the 160 px stage at the closer camera, so
      // almost no particles were ever in frame. This ring hugs the
      // figure — visible, still clearly orbital.
      const radius = 1.8 + Math.random() * 0.7;
      const y = -1.9 + Math.random() * 4.6;
      pos[i * 3] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * radius;
      // ~10 of 40 are teal "insight" particles; the rest gold.
      const c = i % 4 === 3 ? teal : gold;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute("position", new BufferAttribute(pos, 3));
    this.geometry.setAttribute("color", new BufferAttribute(col, 3));
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.85)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.material = new PointsMaterial({
      size: 0.18, // fix8 iter3: 0.14 read as dust at 160 px
      map: new CanvasTexture(c),
      transparent: true,
      opacity: 0,
      vertexColors: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new Points(this.geometry, this.material);
  }

  update(dt: number, controller: AuriAnimationController | null): void {
    const burst = controller?.particleBurstPublic ?? 0;
    const dissolve = controller?.dissolve ?? 0;
    // Goodbye dissolve: the orbital particles are the gold the figure
    // dissolves INTO, so they flare with the burst — then fade with
    // the figure as the dissolve completes.
    const opacity = controller
      ? Math.max(controller.particleOpacity, burst * 0.9) * (1 - dissolve * 0.85)
      : 0;
    this.material.opacity = opacity;
    const speed = 0.15 + burst * 1.2;
    this.points.rotation.y += dt * speed;
    this.points.scale.setScalar(1 + burst * 0.25);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}

/** Plain-three stage: renderer + scene + loop. Created by
 *  AuriCharacter; the caller owns dispose(). */
export class AuriStage {
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly particles: AuriParticles;
  private readonly opts: AuriStageOptions;
  private controller: AuriAnimationController | null = null;
  private rig: AuriRigLoad | null = null;
  private rigLoadId = 0;
  private disposed = false;
  private running = true;
  private rafId = 0;
  private lastNow = 0;
  private firstFrameFired = false;
  private propState: AuriState;
  private readonly onContextLostBound: (e: Event) => void;

  constructor(opts: AuriStageOptions) {
    this.opts = opts;
    this.propState = opts.propState;

    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
    this.renderer.setPixelRatio(opts.dpr);
    this.renderer.setSize(opts.size, opts.size, true);
    this.renderer.toneMapping = NeutralToneMapping; // preserves amber saturation better than ACES
    this.renderer.toneMappingExposure = 1.0; // fix8 F2: 1.25 washed the pearl to uniform cream
    const canvas = this.renderer.domElement;
    canvas.style.display = "block";
    canvas.style.position = "relative";
    canvas.style.zIndex = "1";
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      opts.onStageFailed();
    };
    canvas.addEventListener("webglcontextlost", this.onContextLostBound);
    opts.container.appendChild(canvas);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(34, 1, 0.1, 100);
    // Hero framing (fix8 F4): z 10 → 9.7 so the figure fills the stage.
    // (z=8 clipped the antenna/tail — the full figure is ~5.35 u tall
    // with antenna, not the 4.1 u body the fix7 diagnosis used, so
    // 9.7 lands ~90% fill with float headroom. Verified by pixels.)
    // The idle turntable (F5, user-approved Dec 9, 2026) overrides
    // the old "front view only" note — the controller now sways the
    // model ±12° on Y in idle so the comma body's depth reads.
    this.camera.position.set(0, 0.2, 9.7);
    this.camera.lookAt(0, 0.05, 0);

    // Lighting (stage-owned, Phase 1 values, rebalanced fix8 F2:
    // ambient 1.9 → 0.40 and front fills cut so the ceramic shades
    // instead of washing to uniform cream; rim strengthened
    // 0.6 → 1.0; warm key 1.4 → 1.7 for a stronger directional
    // gradient across the front face).
    this.scene.add(new AmbientLight(0xffffff, 0.4));
    const key = new DirectionalLight(0xfff2dd, 1.7);
    key.position.set(3, 4, 5);
    this.scene.add(key);
    const rim = new DirectionalLight(0xa9d6b5, 1.0);
    rim.position.set(-4, 2, -3);
    this.scene.add(rim);
    const fill1 = new DirectionalLight(0xffffff, 0.35);
    fill1.position.set(-2, -1, 4);
    this.scene.add(fill1);
    const fill2 = new DirectionalLight(0xfff6e8, 0.5);
    fill2.position.set(4, -0.5, -2);
    this.scene.add(fill2);
    const fill3 = new DirectionalLight(0xfff6e8, 0.2);
    fill3.position.set(0, -3, 4);
    this.scene.add(fill3);

    this.particles = new AuriParticles();
    this.scene.add(this.particles.points);

    // GLB loads async; the loop runs from the start so the first
    // frame renders as soon as the rig is ready.
    void this.loadRig();
    this.lastNow = performance.now();
    this.schedule();
  }

  private async loadRig(): Promise<void> {
    const loadId = ++this.rigLoadId;
    let rig: AuriRigLoad;
    try {
      rig = await loadAuriRig();
    } catch (e) {
      if (this.disposed || loadId !== this.rigLoadId) return;
      console.error("[AURI] GLB load failed:", e);
      this.opts.onStageFailed();
      return;
    }
    if (this.disposed || loadId !== this.rigLoadId) {
      rig.dispose();
      return;
    }
    this.rig = rig;
    // The GLB scene joins the stage scene (in R3F this was the
    // <primitive object={scene} /> — dropping it renders particles
    // only, with the mixer running on an invisible figure).
    this.scene.add(rig.scene);
    const handles: AuriRigHandles = rig.handles;
    const c = new AuriAnimationController(handles);
    c.setPropState(this.propState);
    c.attach();
    // Start the initial clip (the prop floor alone never starts one)
    // so the first frame is posed and the idle bob runs from load.
    c.start();
    c.update(0);
    this.controller = c;
    this.opts.onController?.(c);
  }

  /** Forwards the prop state (the floor). Applied immediately once
   *  the controller exists, otherwise held for loadRig. */
  setPropState(s: AuriState): void {
    this.propState = s;
    this.controller?.setPropState(s);
  }

  /** Stage size in px (square). Called when the hero expands /
   *  minimizes (160 ↔ 76) or the diagnostic stage resizes. */
  setSize(size: number, dpr: number): void {
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(size, size, true);
  }

  /** Pause / resume the loop (offscreen or tab hidden — the Phase 1
   *  GPU discipline, as R3F frameloop="never"). */
  setRunning(running: boolean): void {
    if (this.disposed) return;
    if (running === this.running) return;
    this.running = running;
    if (running) {
      this.lastNow = performance.now();
      this.schedule();
    } else {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private schedule(): void {
    if (this.disposed || !this.running || this.rafId) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed || !this.running) return;
    const dt = Math.min((now - this.lastNow) / 1000, 0.05);
    this.lastNow = now;
    if (this.controller) {
      this.controller.update(dt);
      this.particles.update(dt, this.controller);
    }
    this.renderer.render(this.scene, this.camera);
    if (this.controller && !this.firstFrameFired) {
      this.firstFrameFired = true;
      this.opts.onFirstFrame();
    }
    this.schedule();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rigLoadId++;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onContextLostBound);
    this.opts.onController?.(null);
    this.controller?.dispose();
    this.controller = null;
    if (this.rig) this.scene.remove(this.rig.scene);
    this.rig?.dispose();
    this.rig = null;
    this.particles.dispose();
    this.scene.traverse((obj) => {
      const mat = (obj as unknown as { material?: Material | Material[] }).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
