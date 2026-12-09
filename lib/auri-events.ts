// lib/auri-events.ts — the ONLY seam between Genie and AURI (Phase 2).
//
// Typed assistant-event interface + emitter + analyser registry, per
// AURI-PHASE2-DESIGN.md §2. No other file may invent events. This module
// imports nothing from the app — Genie emits, the AURI controller
// subscribes — so there are no import cycles. No React, no context.
//
// Every event is a real Genie occurrence. No timers, no simulation.
// Continuous voice level is NOT an event — the controller polls the
// registered AnalyserNode once per frame (see registerAuriAnalyser).

export type AuriEngine = "live" | "browser";
export type AuriVoicePath = "live" | "cloud-tts" | "speech-synthesis";

export type AuriAssistantEvent =
  | { type: "session.opened"; engine: AuriEngine }
  | { type: "session.ended"; reason: "user" | "idle" | "failed" }
  | { type: "listening.started"; engine: AuriEngine }
  | { type: "user-turn.final"; text: string }
  | { type: "thinking.started"; reason: "answering" | "tool-call" }
  | { type: "tool-call.started"; name: string }
  | { type: "tool-call.finished"; name: string }
  | { type: "model-speech.started"; path: AuriVoicePath }
  | { type: "model-speech.ended"; path: AuriVoicePath }
  | { type: "word-boundary"; charIndex: number; text: string }
  | { type: "turn.complete"; grounded: boolean }
  | { type: "research-ready" }
  | {
      type: "warning";
      kind: "mic-denied" | "live-failure" | "no-voice" | "rate-limited";
      detail?: string;
    }
  | { type: "wake" };

export type AuriEventListener = (e: AuriAssistantEvent) => void;

const listeners = new Set<AuriEventListener>();

/** Minimal emitter. Safe to call from anywhere in Genie; a listener
 *  that throws must never break the Talk loop, so errors are swallowed. */
export function emitAuriEvent(e: AuriAssistantEvent): void {
  for (const fn of listeners) {
    try {
      fn(e);
    } catch {
      /* AURI is a visual mirror only — never break Genie. */
    }
  }
}

export function subscribeAuriEvents(fn: AuriEventListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ---------------------------------------------------------------------------
// Analyser registry — one AnalyserNode per audio-bearing voice path.
// Audio libs register their analyser here; the controller reads it once
// per frame. speech-synthesis has no audio signal (the browser owns the
// output), so it has no analyser — it drives the mouth from
// word-boundary events instead (see AuriAnimationController).
// ---------------------------------------------------------------------------

type AnalyserPath = Exclude<AuriVoicePath, "speech-synthesis">;

const analysers = new Map<AnalyserPath, AnalyserNode | null>();

export function registerAuriAnalyser(path: AnalyserPath, node: AnalyserNode | null): void {
  if (node) analysers.set(path, node);
  else analysers.delete(path);
}

export function getAuriAnalyser(path: AnalyserPath): AnalyserNode | null {
  return analysers.get(path) ?? null;
}
