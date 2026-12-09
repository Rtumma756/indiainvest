// lib/auri.ts — GenieFaceState → AuriState mapping (AURI Phase 3
// redesign, Phase 2).
//
// AURI is a visual mirror only: it consumes the Talk state Genie already
// mirrors to the hero through the existing `onStateChange` seam
// (components/Genie.tsx ~line 630). No Genie logic changes, no data or
// scoring logic here — this file is a pure state translation.
//
// Phase 2 state machine (11 v3 clips + sleeping):
//   idle, greeting, listening, thinking, researching, speaking,
//   positive, negative, explaining, error, goodbye — one per clip in
//   public/auri/auri-v3.glb — plus `sleeping`, which has no clip and
//   renders as the idle clip with the eyes held closed + dimmed
//   (AuriAnimationController). The v3 clip list replaces the Phase 2
//   8-clip rig (auri.glb) and its 7-state union.
//
// Persistent (loop) states: idle, listening, thinking, researching,
// speaking, explaining, sleeping. One-shots (play once, blend back to
// the persistent state underneath): greeting, positive, negative,
// error, goodbye.
//
// The `state` prop is the floor (initial frame, SVG tier, fallback if
// the event feed is ever silent); the event feed wins while a session
// is live (lib/auri-events.ts).
//
// Mapping (GenieFaceState → AuriState):
//   idle      → idle        (default)
//   listening → listening
//   thinking  → thinking
//   speaking  → speaking
//   ready     → positive    (research-ready; the controller plays the
//                            positive one-shot once and the floor
//                            underneath stays idle — the ready-dot, not
//                            the mascot, is the persistent signal)
//   denied    → idle        (floor only — mic-denied drives the `error`
//                            one-shot via the event bus, not a
//                            persistent state)
// ALERT stays unmapped (Phase 1 decision, Phase 3 contextual state
// driven from dashboard context, not the Talk machine). Do not wire it.

import type { GenieFaceState } from "../components/GenieFace";

/** One state per v3 clip, plus `sleeping` (idle clip + closed eyes). */
export type AuriState =
  | "idle"
  | "greeting"
  | "listening"
  | "thinking"
  | "researching"
  | "speaking"
  | "positive"
  | "negative"
  | "explaining"
  | "error"
  | "goodbye"
  | "sleeping";

/** The 11 clip states, in GLB clip order — the diagnostic page's state
 *  buttons and any state picker render this list. */
export const AURI_CLIP_STATES: AuriState[] = [
  "idle",
  "greeting",
  "listening",
  "thinking",
  "researching",
  "speaking",
  "positive",
  "negative",
  "explaining",
  "error",
  "goodbye",
];

/** All states the controller accepts, clips + sleeping. */
export const AURI_STATES: AuriState[] = [...AURI_CLIP_STATES, "sleeping"];

/** One-shots: play once, then blend back to the persistent state. */
export const AURI_ONE_SHOT_STATES: AuriState[] = [
  "greeting",
  "positive",
  "negative",
  "error",
  "goodbye",
];

export function isAuriOneShot(s: AuriState): boolean {
  return (AURI_ONE_SHOT_STATES as AuriState[]).includes(s);
}

/** Persistent clip played for a state. Sleeping has no clip — it
 *  renders on the idle clip with the sleep overlay (eyes held closed). */
export function auriClipForState(s: AuriState): string {
  return s === "sleeping" ? "idle" : s;
}

export const AURI_STATE_LABELS: Record<AuriState, string> = {
  idle: "Idle",
  greeting: "Greeting",
  listening: "Listening",
  thinking: "Thinking",
  researching: "Researching",
  speaking: "Speaking",
  positive: "Positive",
  negative: "Negative",
  explaining: "Explaining",
  error: "Error",
  goodbye: "Goodbye",
  sleeping: "Sleeping",
};

export function mapGenieFaceStateToAuri(state: GenieFaceState): AuriState {
  switch (state) {
    case "listening":
      return "listening";
    case "thinking":
      return "thinking";
    case "speaking":
      return "speaking";
    case "ready":
      return "positive";
    case "denied":
    case "idle":
    default:
      return "idle";
  }
}
