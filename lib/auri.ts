// lib/auri.ts — GenieFaceState → AuriState mapping (AURI Phase 2).
//
// AURI is a visual mirror only: it consumes the Talk state Genie already
// mirrors to the hero through the existing `onStateChange` seam
// (components/Genie.tsx ~line 630). No Genie logic changes, no data or
// scoring logic here — this file is a pure state translation.
//
// Phase 2 union (design doc §3): 7 persistent states driven by the 8
// rig clips. WARNING is NOT a persistent state — it is a transient
// one-shot clip played over the current state, triggered by the
// `warning` event on the event bus (lib/auri-events.ts), so it has no
// entry in this mapping. The `state` prop is the floor (initial frame,
// SVG tier, fallback if the event feed is ever silent); the event feed
// wins while a session is live.
//
// Mapping (design doc §3):
//   idle      → idle        (default)
//   listening → listening   (Phase 1 `curious` pose is now the
//                            `listening` clip itself)
//   thinking  → thinking
//   speaking  → speaking
//   ready     → success     (research-ready; the controller decays the
//                            flash back to idle after ~2.5 s — SUCCESS
//                            is brief, the ready-dot is the persistent
//                            signal)
//   denied    → idle        (floor only — mic-denied drives the
//                            `warning` one-shot via the event bus, not
//                            a persistent state)
// ALERT stays unmapped (Phase 1 decision, Phase 3 contextual state
// driven from dashboard context, not the Talk machine). Do not wire it.

import type { GenieFaceState } from "../components/GenieFace";

export type AuriState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "explaining"
  | "success"
  | "sleeping";

export const AURI_STATES: AuriState[] = [
  "idle",
  "listening",
  "thinking",
  "speaking",
  "explaining",
  "success",
  "sleeping",
];

export const AURI_STATE_LABELS: Record<AuriState, string> = {
  idle: "Idle",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  explaining: "Explaining",
  success: "Success",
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
      return "success";
    case "denied":
    case "idle":
    default:
      return "idle";
  }
}
