// components/auri/AuriAnimationController.ts — pure controller class (no JSX).
//
// Owns the AnimationMixer + morphs, subscribes to the Genie event bus
// (lib/auri-events.ts), and reads the voice analysers (lib/auri-events.ts
// registry). No Genie imports, no AI logic — AURI is a visual mirror
// only. The R3F scene calls `update(dt)` once per frame.
//
// Precedence (design doc §2): event-derived state wins while a session
// is live; the `state` prop (via setPropState) is the floor — initial
// frame, SVG tier, and fallback if the feed is ever silent. If the two
// disagree, the event feed wins.
//
// The only timer-like behaviour is the 2.5 s success-flash decay (a
// decay of a real `research-ready` event, carried over from Phase 1) —
// implemented as a deadline checked in update(), never a setTimeout,
// and never a simulated trigger. EXPLAINING has a 300 ms minimum-hold
// implemented as delayed entry, not a timer: a tool call that finishes
// faster skips straight to THINKING with no flicker.

import type * as THREE from "three";
import { LoopOnce, LoopRepeat } from "three";
import {
  getAuriAnalyser,
  subscribeAuriEvents,
  type AuriAssistantEvent,
  type AuriVoicePath,
} from "../../lib/auri-events";
import type { AuriState } from "../../lib/auri";

/** What AuriRiggedModel hands the controller after the GLB loads. */
export interface AuriRigHandles {
  mixer: THREE.AnimationMixer;
  clips: Map<string, THREE.AnimationClip>;
  /** The AuriHead mesh carrying the 14 morph targets. */
  morphMesh: THREE.Mesh;
  /** One cloned gold material per circuit mesh, so THINKING can light
   *  them staggered (the GLB shares one AuriGold material). */
  circuitMaterials: THREE.MeshStandardMaterial[];
  /** Unlit amber eye material (MeshBasicMaterial, toneMapped false). */
  eyeMaterial: THREE.MeshBasicMaterial | null;
}

const CROSSFADE_MS = 300;
const SUCCESS_FLASH_MS = 2500;
const EXPLAIN_MIN_HOLD_MS = 300;
const BLINK_MS = 120;
const MOUTH_RELEASE_MS = 120;
const ANALYSER_SILENCE_MS = 500;
const CHARS_PER_SECOND = 12; // same estimator as Genie speak() safety timer
const TIME_ENVELOPE_HZ = 2.2; // Phase 1 headBobHz — the honest fallback rate
const EYE_AMBER = 0xeab254;

/** Base circuit emissive intensity per persistent state (Phase 1 values). */
const CIRCUIT_INTENSITY: Record<AuriState, number> = {
  idle: 0.5,
  listening: 1.0,
  thinking: 1.6,
  speaking: 1.2,
  explaining: 1.2,
  success: 2.0,
  sleeping: 0.3,
};

/** Base eye brightness per persistent state (Phase 1 values). */
const EYE_BRIGHTNESS: Record<AuriState, number> = {
  idle: 2.4,
  listening: 2.6,
  thinking: 2.2,
  speaking: 2.6,
  explaining: 2.6,
  success: 3.0,
  sleeping: 1.6,
};

/** States in which the controller drives blinks (design doc §5).
 *  Sleeping owns its blink via the clip (blink_L/R = 1.0); explaining
 *  and success hold their authored poses. */
const BLINK_STATES: AuriState[] = ["idle", "listening", "speaking", "thinking"];

const VISEMES = ["AA", "EE", "IH", "OO", "UU", "MBP", "FV"] as const;
type Viseme = (typeof VISEMES)[number];

/**
 * Dominant grapheme → viseme (§4 Path 1 rule table). The design doc
 * names a `CH` viseme for s/z/ch/sh, but the rig (§5) carries IH, not
 * CH — IH is the nearest sibilant spread, so CH maps to IH here.
 * Returns null when no viseme dominates (mouth_open only).
 */
export function visemeForWord(word: string): Viseme | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return null;
  if (w.includes("ch") || w.includes("sh")) return "IH";
  for (const ch of w) {
    if ("mbp".includes(ch)) return "MBP";
    if ("fv".includes(ch)) return "FV";
    if (ch === "a") return "AA";
    if (ch === "e" || ch === "i") return "EE";
    if (ch === "o" || ch === "u") return "OO";
    if (ch === "s" || ch === "z") return "IH";
  }
  return null;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export class AuriAnimationController {
  private handles: AuriRigHandles;
  private unsubscribe: (() => void) | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private persistentAction: THREE.AnimationAction | null = null;
  private oneShotAction: THREE.AnimationAction | null = null;
  private oneShotName: string | null = null;

  /** Persistent state from the event feed (null = no live session). */
  private eventState: AuriState | null = null;
  /** Floor from the `state` prop. */
  private propState: AuriState = "idle";
  private sessionLive = false;

  private elapsed = 0;
  private blinkAt = 3.2;
  private blinkRemaining = 0;
  private circuitProgress = 1;
  private particleBurst = 0;
  private successUntil = 0; // performance.now() deadline, 0 = inactive
  private explainingPendingAt = 0; // performance.now() when tool-call started
  private explainingActive = false;

  // Voice layer
  private activePath: AuriVoicePath | null = null;
  private mouth = 0;
  private mouthTarget = 0;
  private viseme: Viseme | null = null;
  private visemeValue = 0;
  private wordEndAt = 0; // performance.now() deadline for the current word
  private wordDurationMs = 0;
  private speechStartedAt = 0;
  private boundarySeen = false;
  private fallbackLogged = false;
  private analyserZeroSince = 0;
  private noiseFloor = 0.02;
  private floorCalibratedUntil = 0;
  private floorMin = 1;
  private timeData: Uint8Array<ArrayBuffer> | null = null;

  /** Read by AuriScene each frame for the procedural particles. */
  particleOpacity = 0;
  /** Read by AuriScene each frame (HAPPY burst brightens + speeds them). */
  particleBurstPublic = 0;
  /** Procedural idle motion (fix8 F3 + F5): bones the float/yaw ride
   *  on, resolved from the mixer root. Null-safe — if the rig ever
   *  renames a bone, the motion is skipped instead of crashing. */
  private rootBone: THREE.Object3D | null = null;
  private headBone: THREE.Object3D | null = null;
  /** The mixer root (the GLB scene) — the turntable rides it, since
   *  no clip track targets it (see update()). */
  private modelRoot: THREE.Object3D;
  /** Smoothed idle gate (0→1 in idle, 1→0 elsewhere, ~0.4 s) so the
   *  procedural float/yaw/turntable never snap on a state change. */
  private idleAmount = 0;
  /** Probe/QA log: last clip switches with mixer time. */
  actionLog: string[] = [];

  private logAction(msg: string): void {
    this.actionLog.push(`t=${this.elapsed.toFixed(2)} ${msg}`);
    if (this.actionLog.length > 8) this.actionLog.shift();
  }

  onStateChange?: (s: AuriState) => void;

  private finishedHandler: (e: { action: THREE.AnimationAction }) => void;

  constructor(handles: AuriRigHandles) {
    this.handles = handles;
    this.finishedHandler = (e: { action: THREE.AnimationAction }) => {
      if (this.oneShotAction && e.action === this.oneShotAction) {
        this.oneShotAction = null;
        this.oneShotName = null;
        this.blendToPersistent();
      }
    };
    handles.mixer.addEventListener("finished", this.finishedHandler as (e: unknown) => void);
    // Procedural idle motion rides these bones (fix8 F3/F5); the
    // turntable rides the mixer root itself (no clip track targets it).
    // The mixer is built on the GLB scene (AuriRiggedModel), so the
    // root is an Object3D — getRoot() types it wider.
    this.modelRoot = handles.mixer.getRoot() as THREE.Object3D;
    this.rootBone = this.modelRoot.getObjectByName("Root") ?? null;
    this.headBone = this.modelRoot.getObjectByName("Head") ?? null;
  }

  /** Start the initial persistent clip. The prop floor alone never
   *  starts a clip (setPropState is a no-op when the state is
   *  unchanged), so the host calls this once after attach — otherwise
   *  the figure sits at its bind pose until the first state change. */
  start(): void {
    this.blendToPersistent();
  }

  attach(): void {
    this.unsubscribe = subscribeAuriEvents((e) => this.handleEvent(e));
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.handles.mixer.removeEventListener("finished", this.finishedHandler as (e: unknown) => void);
    for (const a of this.actions.values()) a.stop();
    this.actions.clear();
  }

  /** Probe/QA introspection (lookdev page only — GenieFace never reads
   *  it). Current state, active one-shot/voice path, mouth level, clip
   *  durations, and live morph values. */
  get debugInfo(): {
    state: AuriState;
    sessionLive: boolean;
    oneShot: string | null;
    activePath: AuriVoicePath | null;
    mouth: number;
    clips: { name: string; duration: number }[];
    morphs: Record<string, number>;
    /** Active mixer actions (clip, time, effective weight, running). */
    mixerActions: { clip: string; time: number; weight: number; running: boolean }[];
    /** Last clip switches (mixer-time stamped). */
    actionLog: string[];
  } {
    const dict = this.handles.morphMesh.morphTargetDictionary ?? {};
    const infl = this.handles.morphMesh.morphTargetInfluences ?? [];
    const morphs: Record<string, number> = {};
    for (const [name, idx] of Object.entries(dict)) {
      morphs[name] = +(infl[idx] ?? 0).toFixed(3);
    }
    const mixerActions = (
      (this.handles.mixer as unknown as { _actions?: THREE.AnimationAction[] })._actions ?? []
    ).map((a) => ({
      clip: a.getClip().name,
      time: +a.time.toFixed(2),
      weight: +a.getEffectiveWeight().toFixed(2),
      running: a.isRunning(),
    }));
    return {
      state: this.state,
      sessionLive: this.sessionLive,
      oneShot: this.oneShotName,
      activePath: this.activePath,
      mouth: +this.mouth.toFixed(3),
      clips: [...this.handles.clips.values()].map((c) => ({
        name: c.name,
        duration: +c.duration.toFixed(2),
      })),
      morphs,
      mixerActions,
      actionLog: [...this.actionLog],
    };
  }

  // -- state ---------------------------------------------------------------

  /** Effective persistent state: event feed wins, prop is the floor. */
  get state(): AuriState {
    return this.eventState ?? this.propState;
  }

  /** The `state` prop floor. A `success` prop is edge-triggered: it
   *  plays the success one-shot once (the ready-dot, not the mascot,
   *  is the persistent signal) and the floor underneath is idle. */
  setPropState(s: AuriState): void {
    if (s === "success") {
      if (this.propState !== "success") this.triggerSuccess();
      this.propState = "idle";
      return;
    }
    const changed = s !== this.propState;
    this.propState = s;
    if (changed && !this.eventState) this.blendToPersistent();
  }

  private setEventState(s: AuriState | null): void {
    const prev = this.state;
    this.eventState = s;
    if (this.state !== prev) {
      this.blendToPersistent();
      this.onStateChange?.(this.state);
    }
  }

  private actionFor(clipName: string): THREE.AnimationAction | null {
    const clip = this.handles.clips.get(clipName);
    if (!clip) return null;
    let a = this.actions.get(clipName);
    if (!a) {
      // Loop mode is set by the caller (persistent = Repeat, one-shot
      // = Once); the action is created once and reused.
      a = this.handles.mixer.clipAction(clip);
      this.actions.set(clipName, a);
    }
    return a;
  }

  private playPersistentClip(name: AuriState): void {
    const a = this.actionFor(name);
    if (!a) return;
    this.logAction(`playPersistent:${name}`);
    a.setLoop(LoopRepeat, Infinity);
    a.clampWhenFinished = false;
    a.reset();
    a.setEffectiveWeight(1);
    if (this.oneShotAction) {
      // A one-shot owns the visible pose: the new persistent clip
      // plays underneath at weight 0, so the blend-back lands on it.
      a.play();
      a.setEffectiveWeight(0);
    } else if (this.persistentAction && this.persistentAction !== a) {
      a.play();
      this.persistentAction.crossFadeTo(a, CROSSFADE_MS / 1000, false);
    } else if (this.persistentAction !== a) {
      a.play();
      a.fadeIn(CROSSFADE_MS / 1000);
    }
    this.persistentAction = a;
  }

  private blendToPersistent(): void {
    // A one-shot owns the visible pose until it finishes; the
    // persistent clip underneath still switches so the blend-back
    // lands correctly.
    if (this.oneShotAction) {
      this.playPersistentClip(this.state);
      return;
    }
    this.playPersistentClip(this.state);
    // Entering THINKING replays the staggered circuit illumination.
    if (this.state === "thinking") this.circuitProgress = 0;
  }

  private playOneShot(name: "success" | "warning"): void {
    if (this.oneShotName === name) return; // already playing — no restart
    const a = this.actionFor(name);
    if (!a) return;
    this.logAction(`playOneShot:${name}`);
    a.setLoop(LoopOnce, 1);
    a.clampWhenFinished = true;
    a.reset();
    a.setEffectiveWeight(1);
    if (this.persistentAction) {
      a.play();
      this.persistentAction.crossFadeTo(a, 0.2, false);
    } else {
      a.play();
      a.fadeIn(0.2);
    }
    this.oneShotAction = a;
    this.oneShotName = name;
  }

  private triggerSuccess(): void {
    this.successUntil = performance.now() + SUCCESS_FLASH_MS;
    this.particleBurst = 1;
    this.playOneShot("success");
  }

  // -- events ----------------------------------------------------------------

  private handleEvent(e: AuriAssistantEvent): void {
    switch (e.type) {
      case "session.opened":
        this.sessionLive = true;
        this.setEventState("idle");
        break;
      case "session.ended":
        this.sessionLive = false;
        this.endSpeech();
        if (e.reason === "idle") this.setEventState("sleeping");
        else this.setEventState(null);
        break;
      case "listening.started":
        this.setEventState("listening");
        break;
      case "user-turn.final":
        // Thinking follows immediately via `thinking.started` in both
        // paths; nothing to do here on its own.
        break;
      case "thinking.started":
        // A tool-call thinking beat must not override EXPLAINING.
        if (!this.explainingActive && this.explainingPendingAt === 0) {
          this.setEventState("thinking");
        }
        break;
      case "tool-call.started": {
        // Delayed entry: hold EXPLAINING for the 300 ms minimum-hold
        // so a fast tool call skips straight to THINKING, no flicker.
        this.explainingPendingAt = performance.now();
        break;
      }
      case "tool-call.finished": {
        const wasPending = this.explainingPendingAt !== 0;
        this.explainingPendingAt = 0;
        if (this.explainingActive) {
          this.explainingActive = false;
          this.setEventState("thinking");
        } else if (wasPending) {
          // Finished before the hold elapsed — never showed explaining.
          this.setEventState("thinking");
        }
        break;
      }
      case "model-speech.started":
        this.beginSpeech(e.path);
        this.setEventState("speaking");
        break;
      case "model-speech.ended":
        this.endSpeech();
        this.setEventState(this.sessionLive ? "listening" : null);
        break;
      case "word-boundary":
        this.onWordBoundary(e.charIndex, e.text);
        break;
      case "turn.complete":
        // Groundedness is surfaced by the panel, not the mascot.
        break;
      case "research-ready":
        this.triggerSuccess();
        break;
      case "warning":
        this.playOneShot("warning");
        break;
      case "wake":
        // Mic tap / text submit: clear SLEEPING; session.opened follows.
        if (this.eventState === "sleeping") this.setEventState(null);
        break;
    }
  }

  // -- voice layer -----------------------------------------------------------

  private beginSpeech(path: AuriVoicePath): void {
    this.activePath = path;
    this.speechStartedAt = performance.now();
    this.boundarySeen = false;
    this.fallbackLogged = false;
    this.analyserZeroSince = 0;
    this.mouthTarget = 0;
    this.viseme = null;
    this.visemeValue = 0;
    this.wordEndAt = 0;
    // Noise-floor calibration window: the minimum RMS seen in the
    // first 200 ms after speech starts (PCM lead-in is near-silent).
    this.floorMin = 1;
    this.floorCalibratedUntil = performance.now() + 200;
    this.noiseFloor = 0.02;
  }

  private endSpeech(): void {
    this.activePath = null;
    this.mouthTarget = 0;
    this.viseme = null;
    this.visemeValue = 0;
    this.wordEndAt = 0;
  }

  private onWordBoundary(charIndex: number, text: string): void {
    if (this.activePath !== "speech-synthesis") return;
    this.boundarySeen = true;
    const rest = text.slice(Math.max(0, charIndex));
    const word = rest.split(/\s+/)[0]?.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "") ?? "";
    const durMs = Math.max(150, (word.length / CHARS_PER_SECOND) * 1000);
    this.wordDurationMs = durMs;
    this.wordEndAt = performance.now() + durMs;
    this.viseme = visemeForWord(word);
    this.visemeValue = 0;
  }

  /** RMS of the registered analyser for the active audio path. */
  private analyserRms(path: "live" | "cloud-tts"): number | null {
    const node = getAuriAnalyser(path);
    if (!node) return null;
    if (!this.timeData || this.timeData.length !== node.fftSize) {
      this.timeData = new Uint8Array(node.fftSize);
    }
    try {
      node.getByteTimeDomainData(this.timeData);
    } catch {
      return null;
    }
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const v = (this.timeData[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / this.timeData.length);
  }

  /** TIME_ENVELOPE_FALLBACK — honest label: time-based, not audio-based.
   *  Used when no signal/timing exists (speechSynthesis without
   *  onboundary, or a dead analyser mid-speech). */
  private timeEnvelopeMouth(now: number): number {
    const t = (now - this.speechStartedAt) / 1000;
    // ~2.2 Hz periodic envelope, amplitude 0.35–0.6 with slight
    // per-segment variation (segment start seeds the phase).
    const amp = 0.475 + 0.125 * Math.sin(t * Math.PI * 2 * 0.11);
    return amp * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * TIME_ENVELOPE_HZ));
  }

  private updateVoice(dt: number, now: number): void {
    if (!this.activePath) {
      this.mouthTarget = 0;
    } else if (this.activePath === "speech-synthesis") {
      if (this.wordEndAt > 0 && now <= this.wordEndAt) {
        // Per-word envelope: open over the first third, close over
        // the last third; viseme blends the same way.
        const elapsedMs = this.wordDurationMs - (this.wordEndAt - now);
        const f = clamp01(elapsedMs / this.wordDurationMs);
        const env = f < 1 / 3 ? f * 3 : f > 2 / 3 ? (1 - f) * 3 : 1;
        this.mouthTarget = 0.75 * env;
        this.visemeValue = this.viseme ? 0.8 * env : 0;
      } else if (!this.boundarySeen && now - this.speechStartedAt > 600) {
        // onboundary never fires on this device — time envelope.
        this.mouthTarget = this.timeEnvelopeMouth(now);
        this.visemeValue = 0;
      } else {
        this.mouthTarget = 0;
        this.visemeValue = 0;
      }
    } else {
      // Analyser paths (live / cloud-tts): RMS → mouthOpen.
      const rms = this.analyserRms(this.activePath);
      if (rms === null) {
        if (!this.fallbackLogged) {
          this.fallbackLogged = true;
          console.warn("[AURI] analyser unavailable mid-speech — TIME_ENVELOPE_FALLBACK");
        }
        this.mouthTarget = this.timeEnvelopeMouth(now);
      } else {
        if (now < this.floorCalibratedUntil && rms < this.floorMin) {
          this.floorMin = rms;
          this.noiseFloor = Math.max(0.005, Math.min(0.05, this.floorMin));
        }
        if (rms <= 0.001) {
          if (this.analyserZeroSince === 0) this.analyserZeroSince = now;
          else if (now - this.analyserZeroSince > ANALYSER_SILENCE_MS) {
            if (!this.fallbackLogged) {
              this.fallbackLogged = true;
              console.warn("[AURI] analyser silent >500ms mid-speech — TIME_ENVELOPE_FALLBACK");
            }
            this.mouthTarget = this.timeEnvelopeMouth(now);
          } else {
            this.mouthTarget = 0;
          }
        } else {
          this.analyserZeroSince = 0;
          this.mouthTarget = clamp01((rms - this.noiseFloor) * 4.5);
        }
      }
      this.visemeValue = 0;
    }

    // Fast attack / ~120 ms release so the mouth never flaps, and it
    // closes within ~150 ms of speech end.
    const k = 1 - Math.exp(-dt / (MOUTH_RELEASE_MS / 1000));
    if (this.mouthTarget > this.mouth) this.mouth = this.mouthTarget;
    else this.mouth += (this.mouthTarget - this.mouth) * k;
  }

  // -- per-frame -------------------------------------------------------------

  update(dt: number): void {
    const now = performance.now();
    this.elapsed += dt;
    const state = this.state;

    // EXPLAINING delayed entry (300 ms minimum hold).
    if (this.explainingPendingAt !== 0 && now - this.explainingPendingAt >= EXPLAIN_MIN_HOLD_MS) {
      this.explainingPendingAt = 0;
      this.explainingActive = true;
      this.setEventState("explaining");
    }

    this.handles.mixer.update(dt);

    // Success flash decay (2.5 s from the real research-ready event).
    if (this.successUntil !== 0) {
      if (now >= this.successUntil) {
        this.successUntil = 0;
        this.particleBurst = 0;
      } else {
        this.particleBurst = Math.max(0, (this.successUntil - now) / SUCCESS_FLASH_MS);
      }
    }
    this.particleBurst = Math.max(0, this.particleBurst - dt * 0.8);
    this.particleBurstPublic = this.particleBurst;

    // Particle opacity (fix8 F1): idle baseline 0.4 so the orbital
    // particles — the only depth cue that reads at 160 px — are
    // visible on the landing view, not only while thinking (0.7) or
    // on a success burst (up to 0.9).
    this.particleOpacity = Math.max(
      state === "thinking" ? 0.7 : state === "idle" ? 0.4 : 0,
      this.particleBurst * 0.9,
    );

    // Procedural idle motion (fix8 F3 + F5): the authored idle clip's
    // bob (±0.07 u ≈ ±1.8 px) is below the notice threshold, and the
    // hero lands in idle — so the float, head sway and turntable are
    // added here, on top of the clip, idle-only. Bone offsets are
    // ADDED after mixer.update (the clip rewrites those transforms
    // next frame and we re-apply); the turntable is ASSIGNED to the
    // scene root, which no clip track targets. All three ride
    // idleAmount, which eases 0↔1 over ~0.4 s, so a state change
    // never snaps the figure. Periods (float 3.6 s, yaw 7 s,
    // turntable 12 s) are deliberately different from the clip's 4 s
    // so the combined motion never sits still.
    this.idleAmount +=
      ((state === "idle" ? 1 : 0) - this.idleAmount) * (1 - Math.exp(-dt / 0.4));
    const idle = this.idleAmount;
    const t = this.elapsed;
    if (idle > 0.001) {
      // Float ±0.2 u (~±6.5 px at the closer camera) + head yaw ±4°.
      if (this.rootBone) {
        this.rootBone.position.y += idle * 0.2 * Math.sin((t * Math.PI * 2) / 3.6);
      }
      if (this.headBone) {
        this.headBone.rotation.y += idle * 0.07 * Math.sin((t * Math.PI * 2) / 7);
      }
    }
    // Turntable (F5, user-approved Dec 9, 2026 — overrides the
    // "front view only" note in AuriScene): slow ±12° sway on Y so
    // the comma body's depth is visible. Idle only, gentle by design.
    this.modelRoot.rotation.y = idle * 0.21 * Math.sin((t * Math.PI * 2) / 12);

    // THINKING: circuits illuminate progressively, staggered, 0→1 over
    // ~1.6 s (controller-driven — the exporter cannot animate emissive).
    if (state === "thinking") {
      this.circuitProgress = Math.min(1, this.circuitProgress + dt / 1.6);
    } else {
      this.circuitProgress = 1;
    }
    const base = CIRCUIT_INTENSITY[state];
    const n = this.handles.circuitMaterials.length;
    this.handles.circuitMaterials.forEach((m, i) => {
      const lit = Math.max(0, Math.min(1, this.circuitProgress * n - i));
      m.emissiveIntensity = base * (0.25 + 0.75 * lit);
    });

    // Eye brightness (capped at the authored #EAB254 — never brighter).
    if (this.handles.eyeMaterial) {
      const b = EYE_BRIGHTNESS[state] + (this.successUntil !== 0 ? 0.4 : 0);
      const nn = Math.max(0, Math.min(1, (b - 1.8) / 1.2));
      const f = 0.88 + 0.12 * nn;
      this.handles.eyeMaterial.color.setHex(EYE_AMBER).multiplyScalar(f);
    }

    // Blink (controller-driven, never baked into clips): every ~4–6 s,
    // 120 ms, idle/listening/speaking/thinking only. Sleeping owns its
    // blink via the clip — the controller must not fight it.
    let blink = 0;
    if (BLINK_STATES.includes(state)) {
      if (this.elapsed > this.blinkAt && this.blinkRemaining <= 0) {
        this.blinkRemaining = BLINK_MS / 1000;
        this.blinkAt = this.elapsed + 4.5 + Math.random() * 1.5;
      }
      if (this.blinkRemaining > 0) {
        this.blinkRemaining -= dt;
        const f = 1 - this.blinkRemaining / (BLINK_MS / 1000);
        blink = Math.sin(Math.min(1, Math.max(0, f)) * Math.PI);
      }
    }

    // Voice layer (mouth + visemes), applied AFTER mixer.update so the
    // additive layer wins over any clip morph channels.
    this.updateVoice(dt, now);
    const dict = this.handles.morphMesh.morphTargetDictionary ?? {};
    const infl = this.handles.morphMesh.morphTargetInfluences ?? [];
    const setMorph = (name: string, v: number) => {
      const idx = dict[name];
      if (idx !== undefined && infl[idx] !== undefined) infl[idx] = v;
    };
    if (state !== "sleeping") {
      setMorph("blink_L", blink);
      setMorph("blink_R", blink);
    }
    setMorph("mouth_open", this.mouth);
    for (const v of VISEMES) {
      setMorph(v, this.viseme && v === this.viseme ? this.visemeValue : 0);
    }
  }
}
