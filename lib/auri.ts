// lib/auri.ts — GenieFaceState → AuriState mapping (AURI Phase 1).
//
// AURI is a visual mirror only: it consumes the Talk state Genie already
// mirrors to the hero through the existing `onStateChange` seam
// (components/Genie.tsx ~line 630). No Genie logic changes, no data or
// scoring logic here — this file is a pure state translation.
//
// Mapping (proposal §4, Phase 1):
//   idle      → idle        (default)
//   listening → curious     (the user is talking — AURI is attending)
//   thinking  → thinking
//   speaking  → speaking
//   ready     → happy       (research-ready; Auri.tsx decays the flash
//                            back to idle after ~2.5 s — HAPPY is brief)
//   denied    → reassuring  (mic denied)
// ALERT is intentionally NOT mapped in Phase 1 — it is a Phase 3
// contextual state, driven from dashboard context, not the Talk machine.

import type { AuriState } from "../components/AuriModel";
import type { GenieFaceState } from "../components/GenieFace";

export function mapGenieFaceStateToAuri(state: GenieFaceState): AuriState {
  switch (state) {
    case "listening":
      return "curious";
    case "thinking":
      return "thinking";
    case "speaking":
      return "speaking";
    case "ready":
      return "happy";
    case "denied":
      return "reassuring";
    case "idle":
    default:
      return "idle";
  }
}
