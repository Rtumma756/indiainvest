// components/auri/AuriAnimationController.ts — pure controller class (no JSX).
//
// Owns the AnimationMixer + morphs for the v3 rig
// (public/auri/auri-v3.glb: 11 clips, 22 morphs across 3 meshes),
// subscribes to the Genie event bus (lib/auri-events.ts), and reads the
// voice analysers (lib/auri-events.ts registry). No Genie imports, no AI
// logic — AURI is a visual mirror only. The R3F scene calls `update(dt)`
// once per frame.
//
// Precedence (design doc §2): event-derived state wins while a session
// is live; the `state` prop (via setPropState) is the floor — initial
// frame, SVG tier, and fallback if the feed is ever silent. If the two
// disagree, the event feed wins.
//
// State machine (Phase 3 redesign, Phase 2) — 11 clip states + sleeping:
//   Loops: idle, listening, thinking, researching, speaking, explaining.
//   One-shots (play once, crossfade back to the persistent state):
//     greeting, positive, negative, error, goodbye.
//   Sleeping has no clip: idle clip + eyes held closed + dimmed.
//
// Event → state (real Genie events only; see lib/auri-events.ts):
//   session.opened        → idle (+ greeting one-shot on mount / wake)
//   listening.started     → listening
//   thinking.started      → thinking (never over researching)
//   tool-call.started     → researching (300 ms minimum-hold delay)
//   tool-call.finished    → thinking (flags this turn as tool-backed)
//   model-speech.started  → explaining if the turn was tool-backed,
//                           else speaking
//   model-speech.ended    → listening (session open) or idle
//   research-ready        → positive one-shot (+ 2.5 s particle burst)
//   market-signal         → positive / negative one-shot
//   warning               → error one-shot
//   session.ended user    → goodbye one-shot + golden-particle dissolve
//   session.ended idle    → sleeping
//   session.ended failed  → idle (the warning one-shot already fired)
//   wake                  → clear sleeping (+ greeting one-shot)
//
// Morph layers (applied AFTER mixer.update, so the additive layer wins
// over clip morph channels — the v3 clips author eye expressions and
// viseme shapes; the controller never rewrites them, it only ADDS):
//   - mouth_open: RMS / word-envelope / time-envelope value, added on
//     top of the clip value (no clip keys mouth_open, so this is the
//     amplitude control). Visemes are added only on the
//     speech-synthesis path, where word boundaries give real timing;
//     on analyser paths the clip's own viseme cycle provides the lip
//     shape and RMS provides the amplitude.
//   - blink: CLIP-OWNED in v3 (idle bakes two irregular blinks per
//     6 s loop, speaking one per 2 s loop). The controller writes blink
//     morphs ONLY for sleeping (held at 1.0, eyes closed) — every other
//     state leaves the eyes to the clip.
//   - Holo panel: clip-owned — every clip keys AuriHoloPanel.scale
//     (0.001 except researching = 1.0); crossfades blend it.
//
// The only timer-like behaviour is the 2.5 s positive-flash decay (a
// decay of a real `research-ready` event, carried over from Phase 1) —
// implemented as a deadline checked in update(), never a setTimeout,
// and never a simulated trigger. RESEARCHING has a 300 ms minimum-hold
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
import {
  auriClipForState,
  isAuriOneShot,
  type AuriState,
} from "../../lib/auri";
import {
  primeAuriSfx,
  sfxError,
  sfxGoodbye,
  sfxGreeting,
  sfxNegative,
  sfxPositive,
  sfxResearching,
  sfxThinking,
} from "../../lib/auri-sfx";

/** What AuriRiggedModel hands the controller after the GLB loads. */
export interface AuriRigHandles {
  mixer: THREE.AnimationMixer;
  clips: Map<string, THREE.AnimationClip>;
  /** The three morph meshes of the v3 rig. */
  morphMeshes: { eyeL: THREE.Mesh; eyeR: THREE.Mesh; mouth: THREE.Mesh };
  /** Unlit amber eye material (MeshBasicMaterial, toneMapped false). */
  eyeMaterial: THREE.MeshBasicMaterial | null;
  /** One cloned emerald material per chest bar + chest disc, so
   *  THINKING can light them staggered (the GLB shares materials). */
  chestBarMaterials: THREE.MeshStandardMaterial[];
  /** Cloned bright-gold material of the antenna tip (thinking pulse). */
  antennaTipMaterial: THREE.MeshStandardMaterial | null;
  /** Every unique scene material + its authored base opacity, for the
   *  goodbye dissolve (golden-particle dissolve, §goodbye). */
  fadeMaterials: { material: THREE.Material; baseOpacity: number }[];
}

const CROSSFADE_MS = 300;
const SUCCESS_FLASH_MS = 2500;
const RESEARCH_MIN_HOLD_MS = 300;
const MOUTH_RELEASE_MS = 120;
const ANALYSER_SILENCE_MS = 500;
const CHARS_PER_SECOND = 12; // same estimator as Genie speak() safety timer
const TIME_ENVELOPE_HZ = 2.2; // Phase 1 headBobHz — the honest fallback rate
const EYE_AMBER = 0xeab254;

/** Base chest-bar emissive intensity per persistent state. */
const CHEST_INTENSITY: Record<AuriState, number> = {
  idle: 0.5,
  greeting: 1.0,
  listening: 1.0,
  thinking: 1.6,
  researching: 1.4,
  speaking: 1.2,
  positive: 2.0,
  negative: 0.8,
  explaining: 1.2,
  error: 0.8,
  goodbye: 1.0,
  sleeping: 0.3,
};

/** Base eye brightness per persistent state. */
const EYE_BRIGHTNESS: Record<AuriState, number> = {
  idle: 2.4,
  greeting: 2.8,
  listening: 2.6,
  thinking: 2.2,
  researching: 2.6,
  speaking: 2.6,
  positive: 3.0,
  negative: 2.0,
  explaining: 2.6,
  error: 2.0,
  goodbye: 2.6,
  sleeping: 1.2,
};

const VISEMES = ["AA", "EE", "IH", "OO", "UU", "MBP", "FV"] as const;
type Viseme = (typeof VISEMES)[number];

/**
 * Dominant grapheme → viseme (§4 Path 1 rule table). The design doc
 * names a `CH` viseme for s/z/ch/sh, but the rig carries IH, not CH —
 * IH is the nearest sibilant spread, so CH maps to IH here.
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
  private chestProgress = 1;
  private particleBurst = 0;
  private successUntil = 0; // performance.now() deadline, 0 = inactive
  private researchingPendingAt = 0; // performance.now() when tool-call started
  private researchingActive = false;
  /** True once a tool call finished in the current turn — the reply
   *  that follows is a research-backed explanation, so SPEAKING plays
   *  the explaining clip instead of the speaking clip. Cleared on
   *  turn.complete / session end. */
  private toolCalledThisTurn = false;
  private greetingPlayed = false;
  /** Pre-finish blend-back: set when the crossfade from the active
   *  one-shot back to the persistent clip has started (see update()).
   *  The finished handler is only a safety net when this never ran. */
  private blendBackStarted = false;
  /** Follow-through: decaying settle wobble added to the Root float on
   *  every persistent-state change (see update()). */
  private settle = 0;

  // Voice layer
  private activePath: AuriVoicePath | null = null;
  private mouth = 0;
  private mouthTarget = 0;
  /** Last RMS read from the active analyser (null = no analyser).
   *  Exposed in debugInfo so the diagnostic page / probe can prove
   *  the mouth is RMS-driven rather than time-envelope fallback. */
  private lastRms: number | null = null;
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
  /** Read by AuriScene each frame (burst brightens + speeds them). */
  particleBurstPublic = 0;
  /** Goodbye dissolve amount, 0 = fully visible, 1 = dissolved into
   *  gold particles. Read by AuriScene (particle fade) and applied to
   *  fadeMaterials here. */
  dissolve = 0;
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
        const started = this.blendBackStarted;
        this.oneShotAction = null;
        this.oneShotName = null;
        this.blendBackStarted = false;
        if (!started) {
          // Safety net only: the pre-finish blend-back (update()) is
          // the smooth path. If it never ran (dt spike, tab stall),
          // restore the persistent clip now — reset() re-enables the
          // faded-out action and setEffectiveWeight(1) resumes it at
          // full weight (verified against three r187 in a node harness).
          this.blendToPersistent();
        } else {
          // The manual blend-back may have been cut short by a dt
          // spike: pin the persistent clip at full weight (a no-op
          // when the fade already completed).
          this.persistentAction?.setEffectiveWeight(1);
        }
      }
    };
    handles.mixer.addEventListener("finished", this.finishedHandler as (e: unknown) => void);
    // Procedural idle motion rides these bones (fix8 F3/F5); the
    // turntable rides the mixer root itself (no clip track targets it).
    this.modelRoot = handles.mixer.getRoot() as THREE.Object3D;
    this.rootBone = this.modelRoot.getObjectByName("Root") ?? null;
    this.headBone = this.modelRoot.getObjectByName("Head") ?? null;
  }

  /** Start the initial persistent clip + the mount greeting one-shot.
   *  The prop floor alone never starts a clip (setPropState is a no-op
   *  when the state is unchanged), so the host calls this once after
   *  attach — otherwise the figure sits at its bind pose until the
   *  first state change. */
  start(): void {
    this.blendToPersistent();
    if (!this.greetingPlayed) {
      this.greetingPlayed = true;
      this.playOneShot("greeting");
    }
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
   *  durations, live morph values, dissolve. */
  get debugInfo(): {
    state: AuriState;
    sessionLive: boolean;
    oneShot: string | null;
    activePath: AuriVoicePath | null;
    mouth: number;
    /** Last analyser RMS (null = no analyser / not speaking). */
    rms: number | null;
    dissolve: number;
    toolCalledThisTurn: boolean;
    clips: { name: string; duration: number }[];
    morphs: Record<string, number>;
    /** Active mixer actions (clip, time, effective weight, running). */
    mixerActions: { clip: string; time: number; weight: number; running: boolean }[];
    /** Last clip switches (mixer-time stamped). */
    actionLog: string[];
  } {
    const morphs: Record<string, number> = {};
    const meshes: [string, THREE.Mesh][] = [
      ["AuriEye_L", this.handles.morphMeshes.eyeL],
      ["AuriEye_R", this.handles.morphMeshes.eyeR],
      ["AuriMouth", this.handles.morphMeshes.mouth],
    ];
    for (const [meshName, mesh] of meshes) {
      const dict = mesh.morphTargetDictionary ?? {};
      const infl = mesh.morphTargetInfluences ?? [];
      for (const [name, idx] of Object.entries(dict)) {
        morphs[`${meshName}.${name}`] = +(infl[idx] ?? 0).toFixed(3);
      }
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
      rms: this.lastRms === null ? null : +this.lastRms.toFixed(4),
      dissolve: +this.dissolve.toFixed(3),
      toolCalledThisTurn: this.toolCalledThisTurn,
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

  /** Drive any state from the diagnostic page: loops set the prop
   *  floor, one-shots play once over the persistent state underneath.
   *  (The hero never calls this — Genie drives via events + the
   *  `state` prop.) */
  driveState(s: AuriState): void {
    if (isAuriOneShot(s)) {
      this.playOneShot(s as "greeting" | "positive" | "negative" | "error" | "goodbye");
      return;
    }
    this.setPropState(s);
  }

  /** The `state` prop floor. A one-shot prop is edge-triggered: it
   *  plays the one-shot once (the ready-dot, not the mascot, is the
   *  persistent signal for `positive`) and the floor underneath is
   *  idle. */
  setPropState(s: AuriState): void {
    if (isAuriOneShot(s)) {
      if (this.propState !== s) {
        this.playOneShot(s as "greeting" | "positive" | "negative" | "error" | "goodbye");
      }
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

  private playPersistentClip(state: AuriState): void {
    const clipName = auriClipForState(state);
    const a = this.actionFor(clipName);
    if (!a) return;
    this.logAction(`playPersistent:${clipName}`);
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
    // Follow-through: a small decaying settle wobble on the Root float
    // so the figure lands in the new pose instead of snapping to it.
    this.settle = 1;
  }

  private blendToPersistent(): void {
    // A one-shot owns the visible pose until it finishes; the
    // persistent clip underneath still switches so the blend-back
    // lands correctly.
    this.playPersistentClip(this.state);
    // Entering THINKING replays the staggered chest-bar illumination.
    if (this.state === "thinking") this.chestProgress = 0;
  }

  private playOneShot(name: "greeting" | "positive" | "negative" | "error" | "goodbye"): void {
    if (this.oneShotName === name) return; // already playing — no restart
    const a = this.actionFor(name);
    if (!a) return;
    this.logAction(`playOneShot:${name}`);
    // Interrupt the previous one-shot (if any): fade it out so two
    // one-shots never hold the pose at weight 1 together.
    if (this.oneShotAction && this.oneShotAction !== a) {
      this.oneShotAction.fadeOut(0.15);
    }
    this.blendBackStarted = false;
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
    // SFX + particles per one-shot. Goodbye also arms the dissolve
    // (update() ramps it while the one-shot owns the pose).
    if (name === "greeting") sfxGreeting();
    else if (name === "positive") sfxPositive();
    else if (name === "negative") sfxNegative();
    else if (name === "error") sfxError();
    else if (name === "goodbye") {
      sfxGoodbye();
      this.particleBurst = 1;
    }
  }

  private triggerPositive(): void {
    this.successUntil = performance.now() + SUCCESS_FLASH_MS;
    this.particleBurst = 1;
    this.playOneShot("positive");
  }

  // -- events ----------------------------------------------------------------

  private handleEvent(e: AuriAssistantEvent): void {
    switch (e.type) {
      case "session.opened":
        this.sessionLive = true;
        this.toolCalledThisTurn = false;
        primeAuriSfx();
        this.setEventState("idle");
        break;
      case "session.ended":
        this.sessionLive = false;
        this.endSpeech();
        this.toolCalledThisTurn = false;
        if (e.reason === "idle") this.setEventState("sleeping");
        else if (e.reason === "user") {
          // Goodbye wave + golden-particle dissolve over idle.
          this.setEventState(null);
          this.playOneShot("goodbye");
        } else this.setEventState(null);
        break;
      case "listening.started":
        this.setEventState("listening");
        break;
      case "user-turn.final":
        // Thinking follows immediately via `thinking.started` in both
        // paths; nothing to do here on its own.
        break;
      case "thinking.started":
        // A tool-call researching beat must not override RESEARCHING.
        if (!this.researchingActive && this.researchingPendingAt === 0) {
          this.setEventState("thinking");
          sfxThinking();
        }
        break;
      case "tool-call.started": {
        // Delayed entry: hold RESEARCHING for the 300 ms minimum-hold
        // so a fast tool call skips straight to THINKING, no flicker.
        this.researchingPendingAt = performance.now();
        break;
      }
      case "tool-call.finished": {
        const wasPending = this.researchingPendingAt !== 0;
        this.researchingPendingAt = 0;
        // The reply that follows explains tool-backed results.
        this.toolCalledThisTurn = true;
        if (this.researchingActive) {
          this.researchingActive = false;
          this.setEventState("thinking");
        } else if (wasPending) {
          // Finished before the hold elapsed — never showed researching.
          this.setEventState("thinking");
        }
        break;
      }
      case "model-speech.started":
        this.beginSpeech(e.path);
        // A research-backed reply explains (points at charts); a
        // plain reply speaks. The mouth layer (§voice) applies to
        // both — the clip is the pose, the morphs are the voice.
        this.setEventState(this.toolCalledThisTurn ? "explaining" : "speaking");
        break;
      case "model-speech.ended":
        this.endSpeech();
        this.setEventState(this.sessionLive ? "listening" : null);
        break;
      case "word-boundary":
        this.onWordBoundary(e.charIndex, e.text);
        break;
      case "turn.complete":
        this.toolCalledThisTurn = false;
        // Groundedness is surfaced by the panel, not the mascot.
        break;
      case "research-ready":
        this.triggerPositive();
        break;
      case "market-signal":
        if (e.sentiment === "positive") this.triggerPositive();
        else this.playOneShot("negative");
        break;
      case "warning":
        this.playOneShot("error");
        break;
      case "wake":
        // Mic tap / text submit: clear SLEEPING; session.opened follows.
        primeAuriSfx();
        if (this.eventState === "sleeping") {
          this.setEventState(null);
          // First interaction after sleep gets the greeting wave.
          this.playOneShot("greeting");
        }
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
    this.lastRms = null;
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
    if (!node) {
      this.lastRms = null;
      return null;
    }
    if (!this.timeData || this.timeData.length !== node.fftSize) {
      this.timeData = new Uint8Array(node.fftSize);
    }
    try {
      node.getByteTimeDomainData(this.timeData);
    } catch {
      this.lastRms = null;
      return null;
    }
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const v = (this.timeData[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.timeData.length);
    this.lastRms = rms;
    return rms;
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

    // RESEARCHING delayed entry (300 ms minimum hold).
    if (this.researchingPendingAt !== 0 && now - this.researchingPendingAt >= RESEARCH_MIN_HOLD_MS) {
      this.researchingPendingAt = 0;
      this.researchingActive = true;
      this.setEventState("researching");
      sfxResearching();
    }

    this.handles.mixer.update(dt);

    // Pre-finish blend-back (the smooth return from a one-shot): a
    // finished LoopOnce action is deactivated by the mixer the moment
    // it ends, so crossfading AFTER it finishes is impossible — the
    // return would snap. It must start while the one-shot still runs.
    //
    // A plain crossFadeTo back does NOT work here: fadeOut disables
    // the one-shot the moment its fade completes (three r187
    // _updateWeight), which freezes its time ~0.05 s before its end
    // — it never fires "finished", oneShotName sticks forever, and
    // every later persistent clip plays at weight 0. So the blend-back
    // drives the two weights MANUALLY (no fade interpolants on the
    // one-shot): the persistent fades 0→1 while the one-shot fades
    // 1→0 over the last 0.3 s, completing just before the one-shot
    // ends and fires "finished" on its own. The finished handler is
    // only a safety net (dt spike) that pins the persistent at 1.
    if (this.oneShotAction && !this.blendBackStarted) {
      const remaining = this.oneShotAction.getClip().duration - this.oneShotAction.time;
      if (remaining <= CROSSFADE_MS / 1000 + 0.05) {
        this.blendBackStarted = true;
        const p = this.persistentAction;
        if (p) {
          p.setLoop(LoopRepeat, Infinity);
          p.clampWhenFinished = false;
          p.reset();
          p.play();
          p.setEffectiveWeight(0);
          this.logAction(`blendBack:${p.getClip().name}`);
        }
      }
    }
    if (this.blendBackStarted && this.oneShotAction && this.persistentAction) {
      const remaining = this.oneShotAction.getClip().duration - this.oneShotAction.time;
      // Progress 0→1 as remaining runs 0.35 s → 0.05 s.
      const progress = clamp01(1 - (remaining - 0.05) / (CROSSFADE_MS / 1000));
      this.oneShotAction.setEffectiveWeight(1 - progress);
      this.persistentAction.setEffectiveWeight(progress);
    }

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

    // Goodbye dissolve: while the goodbye one-shot owns the pose the
    // figure fades out into gold particles (burst = 1); afterwards it
    // re-materializes into idle. Materials fade via fadeMaterials
    // below; the procedural particles fade via AuriScene (dissolve).
    const dissolveTarget = this.oneShotName === "goodbye" ? 1 : 0;
    const dissolveTau = dissolveTarget === 1 ? 0.7 : 0.35;
    this.dissolve += (dissolveTarget - this.dissolve) * (1 - Math.exp(-dt / dissolveTau));
    if (this.dissolve < 0.002 && dissolveTarget === 0) this.dissolve = 0;
    if (this.dissolve > 0.998 && dissolveTarget === 1) this.dissolve = 1;
    for (const { material, baseOpacity } of this.handles.fadeMaterials) {
      const m = material as THREE.Material & { opacity: number; transparent: boolean };
      const targetOpacity = baseOpacity * (1 - this.dissolve);
      if (this.dissolve > 0 && !m.transparent) {
        m.transparent = true;
        m.needsUpdate = true;
      } else if (this.dissolve === 0 && m.transparent && baseOpacity >= 1) {
        // Restore fully-opaque materials to opaque rendering; the
        // authored BLEND materials (tail, holo) stay transparent.
        m.transparent = false;
        m.needsUpdate = true;
      }
      m.opacity = targetOpacity;
    }

    // Particle opacity (fix8 F1): idle baseline 0.5 so the orbital
    // particles — the only depth cue that reads at 160 px — are
    // visible on the landing view, not only while thinking (0.7) or
    // on a success burst (up to 0.9).
    this.particleOpacity = Math.max(
      state === "thinking" ? 0.7 : state === "idle" ? 0.5 : 0,
      this.particleBurst * 0.9,
    );

    // Follow-through settle decay (set on every persistent change).
    this.settle = Math.max(0, this.settle - dt / 0.5);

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
    // Settle wobble (follow-through): a small decaying sine on the
    // Root float after every persistent-state change.
    if (this.settle > 0.001 && this.rootBone) {
      this.rootBone.position.y += 0.04 * this.settle * Math.sin(t * Math.PI * 2 * 2.5);
    }
    // Turntable (F5, user-approved Dec 9, 2026 — overrides the
    // "front view only" note in AuriScene): slow ±12° sway on Y so
    // the comma body's depth is visible. Idle only, gentle by design.
    this.modelRoot.rotation.y = idle * 0.21 * Math.sin((t * Math.PI * 2) / 12);

    // THINKING: chest bars illuminate progressively, staggered, 0→1
    // over ~1.6 s (controller-driven — the exporter cannot animate
    // emissive). Antenna tip pulses in thinking.
    if (state === "thinking") {
      this.chestProgress = Math.min(1, this.chestProgress + dt / 1.6);
    } else {
      this.chestProgress = 1;
    }
    const base = CHEST_INTENSITY[state];
    const n = this.handles.chestBarMaterials.length;
    this.handles.chestBarMaterials.forEach((m, i) => {
      const lit = Math.max(0, Math.min(1, this.chestProgress * n - i));
      m.emissiveIntensity = base * (0.25 + 0.75 * lit);
    });
    if (this.handles.antennaTipMaterial) {
      const pulse = state === "thinking" ? 1 + 0.8 * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.5)) : 1;
      this.handles.antennaTipMaterial.emissiveIntensity = pulse;
    }

    // Eye brightness (capped at the authored #EAB254 — never brighter).
    if (this.handles.eyeMaterial) {
      const b = EYE_BRIGHTNESS[state] + (this.successUntil !== 0 ? 0.4 : 0);
      const nn = Math.max(0, Math.min(1, (b - 1.8) / 1.2));
      const f = 0.88 + 0.12 * nn;
      this.handles.eyeMaterial.color.setHex(EYE_AMBER).multiplyScalar(f);
    }

    // Voice layer (mouth + visemes), applied AFTER mixer.update so the
    // additive layer wins over any clip morph channels.
    this.updateVoice(dt, now);
    const mouthMesh = this.handles.morphMeshes.mouth;
    const mouthDict = mouthMesh.morphTargetDictionary ?? {};
    const mouthInfl = mouthMesh.morphTargetInfluences ?? [];
    const addMouthMorph = (name: string, v: number) => {
      const idx = mouthDict[name];
      if (idx === undefined || mouthInfl[idx] === undefined) return;
      mouthInfl[idx] = clamp01(mouthInfl[idx] + v);
    };
    // mouth_open is the amplitude control (no clip keys it); the
    // speaking clip's viseme cycle provides lip shape on analyser
    // paths, and the word-boundary viseme is ADDED on the
    // speech-synthesis path only.
    addMouthMorph("mouth_open", this.mouth);
    if (this.activePath === "speech-synthesis" && this.viseme && this.visemeValue > 0) {
      addMouthMorph(this.viseme, this.visemeValue);
    }
    // Speech-energy head nod (additive after mixer.update, so it
    // composes with the clip's head pose): the head follows the voice.
    if (this.headBone && this.activePath && this.mouth > 0.05) {
      this.headBone.rotation.x += this.mouth * 0.04 * Math.sin(t * Math.PI * 2 * TIME_ENVELOPE_HZ);
    }

    // Sleeping: eyes held closed (blink = 1.0 on both eye meshes).
    // Every other state's blinks are clip-authored (idle bakes two
    // irregular blinks per 6 s loop, speaking one per 2 s loop) and
    // the controller must not fight them.
    if (state === "sleeping") {
      for (const eye of [this.handles.morphMeshes.eyeL, this.handles.morphMeshes.eyeR]) {
        const dict = eye.morphTargetDictionary ?? {};
        const infl = eye.morphTargetInfluences ?? [];
        const idx = dict["blink"];
        if (idx !== undefined && infl[idx] !== undefined) infl[idx] = 1;
      }
    }
  }
}
