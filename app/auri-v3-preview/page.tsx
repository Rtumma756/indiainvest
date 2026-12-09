// app/auri-v3-preview/page.tsx — AURI Phase 3 redesign, Phase 2 diagnostic.
//
// Standalone diagnostic page for the v3 state machine. It hosts the
// REAL production path — components/auri/AuriCharacter + the
// AuriAnimationController — so every check here exercises the code the
// hero runs, not a parallel re-implementation.
//
// Three ways to drive it:
//   1. State buttons — all 11 clip states, via controller.driveState().
//      Loops set the prop floor; one-shots (greeting / positive /
//      negative / error / goodbye) play once and blend back.
//   2. Simulated Genie events — the same real events Genie emits
//      (lib/auri-events.ts), fired from buttons here. Labelled
//      SIMULATED: they prove the controller reacts to the event feed
//      exactly as it would to a live Talk session, without a mic.
//   3. Speaking probes — an oscillator through a real AnalyserNode
//      (RMS-driven mouth, cloud-tts path, silent: gain 0 after the
//      analyser) and a scripted word-boundary run (speech-synthesis
//      path: per-word envelopes + visemes, no audio).
//
// The readout line INCLUDES A FRAME COUNTER (proves the animation
// loop actually advances) and the live mouth level, active voice
// path, one-shot, and dissolve amount.
//
// Diagnostic-only, reachable ONLY by direct URL (/auri-v3-preview).
// No links to it from any production UI; no app code reads it. The
// hero/production path renders NO diagnostics (Phase 2 brief §6) —
// this readout stays on this page only.
//
// Query params: ?clip=<state> drives that state on load.
// Headless probe hook (this page only): window.__AURI_V3_PROBE__
//   { clips, morphs, play(name), driveState(name), emit(event),
//     startOscSpeech(), stopOscSpeech(), simulateWords(),
//     get frame(), get state(), get debugInfo(), get mixerTime() }

"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  AURI_CLIP_STATES,
  AURI_STATE_LABELS,
  type AuriState,
} from "../../lib/auri";
import {
  emitAuriEvent,
  registerAuriAnalyser,
  type AuriAssistantEvent,
} from "../../lib/auri-events";
import type { AuriAnimationController } from "../../components/auri/AuriAnimationController";

const AuriCharacter = dynamic(() => import("../../components/auri/AuriCharacter"), {
  ssr: false,
  loading: () => <span aria-hidden="true" />,
});

const SIM_EVENTS: { label: string; event: AuriAssistantEvent }[] = [
  { label: "session.opened (live)", event: { type: "session.opened", engine: "live" } },
  { label: "listening.started", event: { type: "listening.started", engine: "live" } },
  { label: "user-turn.final", event: { type: "user-turn.final", text: "How is Reliance doing?" } },
  { label: "thinking.started", event: { type: "thinking.started", reason: "answering" } },
  { label: "tool-call.started", event: { type: "tool-call.started", name: "getFundamentals" } },
  { label: "tool-call.finished", event: { type: "tool-call.finished", name: "getFundamentals" } },
  { label: "model-speech.started (live)", event: { type: "model-speech.started", path: "live" } },
  { label: "model-speech.started (cloud-tts)", event: { type: "model-speech.started", path: "cloud-tts" } },
  { label: "model-speech.ended", event: { type: "model-speech.ended", path: "live" } },
  { label: "turn.complete", event: { type: "turn.complete", grounded: true } },
  { label: "research-ready → positive", event: { type: "research-ready" } },
  { label: "market-signal +", event: { type: "market-signal", sentiment: "positive", source: "regime" } },
  { label: "market-signal −", event: { type: "market-signal", sentiment: "negative", source: "regime" } },
  { label: "warning: mic-denied → error", event: { type: "warning", kind: "mic-denied" } },
  { label: "session.ended (user) → goodbye", event: { type: "session.ended", reason: "user" } },
  { label: "session.ended (idle) → sleeping", event: { type: "session.ended", reason: "idle" } },
  { label: "wake", event: { type: "wake" } },
];

const WORDS_TEXT = "Reliance looks strong today";

export default function AuriV3PreviewPage() {
  const [status, setStatus] = useState("Loading auri-v3.glb…");
  const [activeState, setActiveState] = useState<AuriState>("idle");
  const [readout, setReadout] = useState("—");
  const [oscOn, setOscOn] = useState(false);
  const [wordsOn, setWordsOn] = useState(false);
  const controllerRef = useRef<AuriAnimationController | null>(null);
  const framesRef = useRef(0);
  const pendingClipRef = useRef<AuriState | null>(null);
  const oscRef = useRef<{
    ctx: AudioContext;
    analyser: AnalyserNode;
  } | null>(null);
  const wordTimersRef = useRef<number[]>([]);

  // Client-only URL sync (?clip=<state>), applied once the
  // controller arrives (see onController below).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("clip");
    if (c && (AURI_CLIP_STATES as string[]).includes(c)) {
      pendingClipRef.current = c as AuriState;
    }
  }, []);

  const onController = (c: AuriAnimationController | null) => {
    controllerRef.current = c;
    if (!c) return;
    const info = c.debugInfo;
    setStatus(
      `Loaded auri-v3.glb via AuriCharacter — ${info.clips.length} clips ` +
        `(${info.clips.map((x) => x.name).join(", ")}) · 22 morphs · state machine live`,
    );
    if (pendingClipRef.current) {
      c.driveState(pendingClipRef.current);
      pendingClipRef.current = null;
    }
  };

  // Frame counter + 4 Hz readout from the live controller.
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let lastFpsAt = performance.now();
    let fps = 0;
    let framesAtFps = 0;
    let lastReadout = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      frames += 1;
      framesRef.current = frames;
      framesAtFps += 1;
      if (now - lastFpsAt >= 1000) {
        fps = Math.round((framesAtFps * 1000) / (now - lastFpsAt));
        framesAtFps = 0;
        lastFpsAt = now;
      }
      if (now - lastReadout >= 250) {
        lastReadout = now;
        const c = controllerRef.current;
        if (c) {
          const info = c.debugInfo;
          const mixerTime =
            info.mixerActions.find((a) => a.weight > 0.5)?.time ?? 0;
          setActiveState(info.state);
          setReadout(
            `state: ${info.state} · oneShot: ${info.oneShot ?? "—"} · frame: ${frames} · fps: ${fps} · ` +
              `mixer: ${mixerTime.toFixed(2)}s · mouth: ${info.mouth.toFixed(2)} · rms: ${info.rms === null ? "—" : info.rms.toFixed(3)} · path: ${info.activePath ?? "—"} · ` +
              `dissolve: ${info.dissolve.toFixed(2)} · clips: ${info.clips.length} · morphs: 22`,
          );
        } else {
          setReadout(`state: loading · frame: ${frames} · fps: ${fps} · dt: ${dt.toFixed(3)}s`);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Oscillator speech probe (RMS path, cloud-tts): a real AnalyserNode
  // fed by an oscillator with a 3 Hz amplitude LFO, silent to the
  // speakers (gain 0 after the analyser). The controller's mouth is
  // driven by the measured RMS — the readout's mouth value proves it.
  const startOscSpeech = () => {
    if (oscRef.current) return;
    try {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const osc = ctx.createOscillator();
      osc.frequency.value = 180;
      const amp = ctx.createGain();
      amp.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.4;
      lfo.connect(lfoGain);
      lfoGain.connect(amp.gain);
      const silent = ctx.createGain();
      silent.gain.value = 0;
      osc.connect(amp);
      amp.connect(analyser);
      analyser.connect(silent);
      silent.connect(ctx.destination);
      osc.start();
      lfo.start();
      oscRef.current = { ctx, analyser };
      registerAuriAnalyser("cloud-tts", analyser);
      emitAuriEvent({ type: "model-speech.started", path: "cloud-tts" });
      setOscOn(true);
    } catch (e) {
      setStatus(`Oscillator probe failed: ${String((e as Error)?.message ?? e)}`);
    }
  };
  const stopOscSpeech = () => {
    const o = oscRef.current;
    oscRef.current = null;
    registerAuriAnalyser("cloud-tts", null);
    emitAuriEvent({ type: "model-speech.ended", path: "cloud-tts" });
    setOscOn(false);
    if (o) void o.ctx.close().catch(() => undefined);
  };

  // Word-boundary probe (speech-synthesis path): scripted
  // word-boundary events for a sample sentence — per-word envelopes +
  // visemes, no audio. Explicitly SIMULATED (no speechSynthesis run).
  const simulateWords = () => {
    if (wordTimersRef.current.length > 0) return;
    setWordsOn(true);
    emitAuriEvent({ type: "model-speech.started", path: "speech-synthesis" });
    const words = WORDS_TEXT.split(" ");
    let idx = 0;
    words.forEach((w, wi) => {
      idx = WORDS_TEXT.indexOf(w, idx);
      const at = idx;
      idx += w.length;
      wordTimersRef.current.push(
        window.setTimeout(() => {
          emitAuriEvent({ type: "word-boundary", charIndex: at, text: WORDS_TEXT });
        }, 350 * wi),
      );
    });
    wordTimersRef.current.push(
      window.setTimeout(() => {
        emitAuriEvent({ type: "model-speech.ended", path: "speech-synthesis" });
        wordTimersRef.current = [];
        setWordsOn(false);
      }, 350 * words.length + 500),
    );
  };

  useEffect(() => {
    return () => {
      wordTimersRef.current.forEach((t) => window.clearTimeout(t));
      wordTimersRef.current = [];
      if (oscRef.current) {
        registerAuriAnalyser("cloud-tts", null);
        void oscRef.current.ctx.close().catch(() => undefined);
        oscRef.current = null;
      }
    };
  }, []);

  // Headless probe hook (this page only, never the product).
  useEffect(() => {
    (window as unknown as { __AURI_V3_PROBE__?: unknown }).__AURI_V3_PROBE__ = {
      clips: AURI_CLIP_STATES,
      morphs: {
        AuriEye_L: ["blink", "happy", "concerned", "brow_raise", "brow_lower"],
        AuriEye_R: ["blink", "happy", "concerned", "brow_raise", "brow_lower"],
        AuriMouth: ["mouth_open", "smile", "frown", "AA", "EE", "IH", "OO", "UU", "MBP", "FV", "concerned", "apologetic"],
      },
      play: (n: string) => controllerRef.current?.driveState(n as AuriState),
      driveState: (n: string) => controllerRef.current?.driveState(n as AuriState),
      emit: (e: AuriAssistantEvent) => emitAuriEvent(e),
      startOscSpeech,
      stopOscSpeech,
      simulateWords,
      get frame() {
        return framesRef.current;
      },
      get state() {
        return controllerRef.current?.debugInfo.state ?? "loading";
      },
      get debugInfo() {
        return controllerRef.current?.debugInfo ?? null;
      },
      get mixerTime() {
        const info = controllerRef.current?.debugInfo;
        return info?.mixerActions.find((a) => a.weight > 0.5)?.time ?? 0;
      },
    };
    return () => {
      delete (window as unknown as { __AURI_V3_PROBE__?: unknown }).__AURI_V3_PROBE__;
    };
    // startOscSpeech / simulateWords are stable enough for the hook;
    // they only touch refs.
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
          Phase 3 redesign · Phase 2 · Diagnostic only
        </p>
        <h1 style={{ fontSize: 26, margin: "6px 0 4px" }}>AURI v3 — state machine</h1>
        <p style={{ color: "rgba(245,244,240,0.65)", fontSize: 14, margin: "0 0 8px", maxWidth: 640 }}>
          The real production path (<code>components/auri/AuriCharacter</code> + controller) over the v3 rig
          (<code>public/auri/auri-v3.glb</code>, 11 clips, 22 morphs). State buttons drive the machine directly;
          simulated Genie events fire the real event bus. Diagnostic-only — not linked from production UI, and the
          hero renders no diagnostics.
        </p>
        <p style={{ color: "rgba(245,244,240,0.65)", fontSize: 13, margin: "0 0 20px" }}>{status}</p>

        <h2 style={{ fontSize: 14, margin: "0 0 8px", color: "#D8AD62" }}>States (all 11 clips)</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          {AURI_CLIP_STATES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => controllerRef.current?.driveState(s)}
              aria-pressed={activeState === s}
              style={btn(activeState === s)}
            >
              {AURI_STATE_LABELS[s]}
              {["greeting", "positive", "negative", "error", "goodbye"].includes(s) ? " · once" : ""}
            </button>
          ))}
          <button
            type="button"
            onClick={() => controllerRef.current?.driveState("sleeping")}
            aria-pressed={activeState === "sleeping"}
            style={btn(activeState === "sleeping")}
          >
            Sleeping · idle+closed eyes
          </button>
        </div>

        <h2 style={{ fontSize: 14, margin: "16px 0 8px", color: "#D8AD62" }}>Simulated Genie events (real bus, labelled simulated)</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          {SIM_EVENTS.map((s) => (
            <button key={s.label} type="button" onClick={() => emitAuriEvent(s.event)} style={btn(false)}>
              {s.label}
            </button>
          ))}
        </div>

        <h2 style={{ fontSize: 14, margin: "16px 0 8px", color: "#D8AD62" }}>Speaking probes</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, alignItems: "center" }}>
          <button type="button" onClick={oscOn ? stopOscSpeech : startOscSpeech} aria-pressed={oscOn} style={btn(oscOn)}>
            {oscOn ? "Stop oscillator speech (RMS)" : "Start oscillator speech (RMS → mouth)"}
          </button>
          <button type="button" onClick={simulateWords} disabled={wordsOn} aria-pressed={wordsOn} style={btn(wordsOn)}>
            Simulate word boundaries (“{WORDS_TEXT}”)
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
          <div style={{ width: 480, height: 480, maxWidth: "100%" }}>
            <AuriCharacter state="idle" size={480} onController={onController} />
          </div>
          <figcaption style={{ color: "rgba(245,244,240,0.65)", fontSize: 12, marginTop: 8 }}>
            480px stage · fix8 lighting · fov 34, z 9.7 · frame counter above must keep advancing while a clip plays ·
            greeting waves once on mount
          </figcaption>
        </figure>
      </div>
    </main>
  );
}
