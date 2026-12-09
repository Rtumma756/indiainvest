// lib/auri-sfx.ts — subtle Web Audio sound effects for AURI state
// changes (Phase 3 redesign, Phase 2).
//
// Synthesized in the browser with the Web Audio API — no audio files,
// no new vendor, no spending, nothing fetched. Short sine/triangle
// tones with fast exponential decays, quiet (peak gain 0.02–0.06), one
// or two notes per event. Deliberately NOT robotic beeping: no square
// waves, no repeated chirps, no sound on every transition — only the
// named moments below, and thinking is throttled (max once per 5 s)
// because it fires often.
//
// Autoplay discipline: the AudioContext is created lazily and resumed
// only from a real user-gesture path (session.opened / wake, which
// follow a mic tap). If the context is suspended or creation fails,
// every call is a silent no-op — SFX never throws and never blocks
// the Talk loop. Sounds are skipped while the tab is hidden. There is
// no mute toggle in the UI; `setAuriSfxEnabled(false)` is the probe /
// QA hook.

let ctx: AudioContext | null = null;
let enabled = true;
let lastThinkingAt = 0;

const THINKING_THROTTLE_MS = 5000;

/** Create (or resume) the shared context. Safe to call any time —
 *  returns null when audio is unavailable or still suspended. */
function ac(): AudioContext | null {
  if (!enabled) return null;
  if (typeof window === "undefined") return null;
  if (document.hidden) return null;
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      // Resume is a promise; a rejection (no gesture yet) just leaves
      // the context suspended and this call silent.
      void ctx.resume().catch(() => undefined);
      if (ctx.state === "suspended") return null;
    }
    return ctx;
  } catch {
    return null;
  }
}

/** One soft tone: sine/triangle, quick attack, exponential decay. */
function tone(opts: {
  freq: number;
  freqEnd?: number;
  dur: number;
  type?: OscillatorType;
  gain: number;
  delay?: number;
  pan?: number;
}): void {
  const c = ac();
  if (!c) return;
  try {
    const t0 = c.currentTime + (opts.delay ?? 0);
    const osc = c.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t0 + opts.dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(opts.gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    const panner = c.createStereoPanner();
    panner.pan.value = opts.pan ?? 0;
    osc.connect(g);
    g.connect(panner);
    panner.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + opts.dur + 0.05);
  } catch {
    /* SFX is decoration — never throw. */
  }
}

/** Prime the context from a user gesture (mic tap / session open).
 *  Creating here keeps the first real sound (greeting) audible instead
 *  of lost to a suspended context. */
export function primeAuriSfx(): void {
  ac();
}

export function setAuriSfxEnabled(v: boolean): void {
  enabled = v;
}

/** Hero mount / first interaction — warm two-note greeting chime. */
export function sfxGreeting(): void {
  tone({ freq: 659.25, dur: 0.22, gain: 0.05 });
  tone({ freq: 783.99, dur: 0.3, gain: 0.045, delay: 0.09 });
}

/** Holo panel interaction — a soft high shimmer as AURI reaches for
 *  the panel (researching entry). */
export function sfxResearching(): void {
  tone({ freq: 1174.66, freqEnd: 1760, dur: 0.18, gain: 0.025 });
  tone({ freq: 1567.98, dur: 0.14, gain: 0.02, delay: 0.05 });
}

/** Thinking entry — one very soft low tick, throttled (it fires
 *  often; a sound every time would be beeping). */
export function sfxThinking(): void {
  const now = performance.now();
  if (now - lastThinkingAt < THINKING_THROTTLE_MS) return;
  lastThinkingAt = now;
  tone({ freq: 329.63, dur: 0.09, type: "triangle", gain: 0.02 });
}

/** Positive market / research-ready — warm major third. */
export function sfxPositive(): void {
  tone({ freq: 523.25, dur: 0.25, gain: 0.05 });
  tone({ freq: 659.25, dur: 0.32, gain: 0.045, delay: 0.08 });
}

/** Negative market — one calm low tone. No alarm, no panic. */
export function sfxNegative(): void {
  tone({ freq: 220, dur: 0.35, gain: 0.04 });
}

/** Error / warning — soft low tone, same register as negative. */
export function sfxError(): void {
  tone({ freq: 164.81, dur: 0.28, gain: 0.04 });
}

/** Goodbye — gentle descending shimmer as the figure dissolves. */
export function sfxGoodbye(): void {
  tone({ freq: 392, dur: 0.3, gain: 0.045 });
  tone({ freq: 329.63, dur: 0.4, gain: 0.04, delay: 0.12 });
}
