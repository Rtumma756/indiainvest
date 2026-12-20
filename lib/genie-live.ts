/**
 * Gemini Live Talk engine for IndiaInvest Genie — the "live voice" path.
 *
 * Why this exists: the Web Speech API (lib/voice.ts) cannot reach
 * Muse/ChatGPT/Claude voice quality, and on the user's iPhone its
 * speech recognition is English-only — Telugu/Gujarati listening fails
 * outright. Gemini Live is a native speech-to-speech session: it
 * listens AND speaks in English, Telugu and Gujarati, with barge-in
 * (interrupt Genie mid-sentence) and sub-second turn-taking.
 *
 * Free tier: model gemini-4-live (primary, thinking_level MINIMAL for
 * near-instant replies) on the Gemini free tier ($0 at the user's
 * usage; input/output audio free up to the published caps, hard stop
 * on 429 — no charge). If the primary model cannot start (token or
 * connect failure, or the socket closes before setup completes), the
 * session seamlessly retries once on gemini-3.8-live with a fresh
 * token locked to that model; only if that also fails does Talk fall
 * back to the browser voice / TTS path. The browser never sees the API key: the
 * session connects with a short-lived ephemeral token minted by
 * /api/genie-live-token (single use, 1 minute to start, 30 min expiry).
 *
 * Audio: mic via getUserMedia + AudioWorklet, resampled to 16 kHz PCM
 * in the worklet; model audio comes back as 24 kHz PCM and is played
 * gaplessly through scheduled AudioContext buffers. Barge-in stops
 * playback the moment the server says the user interrupted.
 *
 * Safety valves (an open mic bills input, and a session can run away):
 *  - idle auto-end: ~60 s with no user speech and no model speech ends
 *    the session (mandatory);
 *  - max session: a proactive resumption reconnect at ~9 minutes, so
 *    the server never force-closes the call mid-sentence (GoAway is
 *    handled the same way);
 *  - one automatic reconnect on an unexpected drop, using the session
 *    resumption handle + a fresh token; after that the failure is
 *    surfaced honestly and Talk falls back (browser voice / Type).
 *
 * Test hook (no production effect): when `window.__GENIE_LIVE_TEST__`
 * is set, `connect` is taken from there instead of the real SDK, and
 * `idleMs` overrides the idle timeout — the Playwright suite drives
 * the whole engine through a mock transport this way.
 */
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
  type Tool,
} from "@google/genai";
import type { Lang } from "./i18n";
import { registerAuriAnalyser } from "./auri-events";

/** Primary Live model (Dec 12, 2026 upgrade). */
export const LIVE_MODEL = "gemini-4-live";
/** Seamless fallback if the primary cannot start a session. */
export const LIVE_FALLBACK_MODEL = "gemini-3.8-live";
/** The only models the token route will lock a token to. */
export const LIVE_MODELS = [LIVE_MODEL, LIVE_FALLBACK_MODEL] as const;
export type LiveModel = (typeof LIVE_MODELS)[number];
/** Mic in: 16 kHz 16-bit PCM mono. Model out: 24 kHz 16-bit PCM mono. */
export const LIVE_INPUT_RATE = 16000;
export const LIVE_OUTPUT_RATE = 24000;
/** Silence (no user speech, no model speech) that ends the session. */
export const LIVE_IDLE_END_MS = 60_000;
/** Proactive resumption reconnect before the server ends a long call. */
export const LIVE_MAX_SESSION_MS = 9 * 60 * 1000;
/** After the last model buffer drains, hold the mic gate this long so
 * the speaker echo dies before the mic opens again. */
export const MIC_GATE_TAIL_MS = 250;
/** Tap-to-interrupt window: after the user taps the mic circle while
 * Genie speaks, the mic stays open this long for their voice to reach
 * the server and end the model's turn for real. */
export const BARGE_IN_WINDOW_MS = 5_000;
/** A resumption held back because the model was speaking reconnects
 * no later than this after it fell due (server session cap). */
export const RESUMPTION_GRACE_MS = 60_000;

export type LiveVoiceState = "connecting" | "listening" | "speaking" | "ended";
export type LiveFailureKind =
  | "no-key"
  | "rate-limited"
  | "unavailable"
  | "mic-denied"
  | "unsupported";

export interface LiveEngineCallbacks {
  onState: (state: LiveVoiceState) => void;
  onUserTranscript: (text: string, isFinal: boolean) => void;
  onModelTranscript: (text: string, isFinal: boolean) => void;
  onTurnComplete: (userText: string, modelText: string) => void;
  onFailure: (kind: LiveFailureKind) => void;
  onIdleEnd: () => void;
}

export type LiveToolHandler = (
  name: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

export interface LiveFetchTokenResult {
  token?: string;
  /** "no-key" | "rate-limited" | "unavailable" — mirrors the token route. */
  error?: string;
}

export interface LiveSessionLike {
  sendRealtimeInput: (params: { audio?: { data?: string; mimeType?: string } }) => void;
  sendClientContent: (params: {
    turns?: Array<{ role: string; parts: Array<{ text: string }> }>;
    turnComplete?: boolean;
  }) => void;
  sendToolResponse: (params: {
    functionResponses: Array<{
      id?: string;
      name?: string;
      response?: Record<string, unknown>;
    }>;
  }) => void;
  sendContextUpdate: (params: { systemInstruction?: string }) => void;
  close: () => void;
}

export interface LiveTransport {
  connect: (opts: {
    model: string;
    config: Record<string, unknown>;
    callbacks: {
      onopen: () => void;
      onmessage: (msg: LiveServerMessage) => void;
      onerror: (e: unknown) => void;
      onclose: () => void;
    };
  }) => Promise<LiveSessionLike>;
}

interface TestHook {
  connect?: LiveTransport["connect"];
  idleMs?: number;
  /** Proactive-resumption override (tests only) — defaults to LIVE_MAX_SESSION_MS. */
  maxSessionMs?: number;
}

function getTestHook(): TestHook | null {
  if (typeof window === "undefined") return null;
  const hook = (window as unknown as { __GENIE_LIVE_TEST__?: TestHook }).__GENIE_LIVE_TEST__;
  return hook && typeof hook === "object" ? hook : null;
}

/** AudioWorklet processor: resample mic input to 16 kHz Int16 PCM. */
const CAPTURE_WORKLET = `
class GenieCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.pos = 0;
    this.carry = new Float32Array(0);
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input || input.length === 0) return true;
    const merged = new Float32Array(this.carry.length + input.length);
    merged.set(this.carry, 0);
    merged.set(input, this.carry.length);
    this.carry = merged;
    const out = [];
    while (this.pos + 1 < this.carry.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      out.push(this.carry[i] + (this.carry[i + 1] - this.carry[i]) * frac);
      this.pos += this.step;
    }
    const consumed = Math.floor(this.pos);
    if (consumed > 0) {
      this.carry = this.carry.slice(consumed);
      this.pos -= consumed;
    }
    if (out.length > 0) {
      const pcm = new Int16Array(out.length);
      for (let n = 0; n < out.length; n++) {
        const s = Math.max(-1, Math.min(1, out[n]));
        pcm[n] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
    }
    return true;
  }
}
registerProcessor('genie-capture', GenieCaptureProcessor);
`;

function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(binary);
}

function base64ToPcm(b64: string): Int16Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

function isRateLimitError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return /429|RESOURCE_EXHAUSTED|quota|exceeded/i.test(msg);
}

export interface GenieLiveOptions {
  /** Mint a token locked to `model` (primary or fallback). */
  fetchToken: (model: LiveModel) => Promise<LiveFetchTokenResult>;
  lang: Lang;
  systemInstruction: string;
  tools: Tool[];
  onToolCall: LiveToolHandler;
  callbacks: LiveEngineCallbacks;
  /** Idle auto-end override (tests only) — defaults to LIVE_IDLE_END_MS. */
  idleMs?: number;
  /** Proactive-resumption override (tests only) — defaults to LIVE_MAX_SESSION_MS. */
  maxSessionMs?: number;
}

/** Outcome of one connectLive attempt. `gen` is the attempt's
 * connect generation: if it no longer equals the session's current
 * generation, a newer attempt superseded this one and owns the
 * outcome — the caller must neither fail nor fall back, whatever
 * `ok`/`error` say. connectLive never throws, so the sentinel
 * survives the rejection path too (a thrown error would lose it). */
interface ConnectLiveResult {
  gen: number;
  ok: boolean;
  error: unknown;
}

const LANG_NAME: Record<Lang, string> = {
  en: "English",
  te: "Telugu",
  gu: "Gujarati",
};

export class GenieLiveSession {
  private opts: GenieLiveOptions;
  private session: LiveSessionLike | null = null;
  private audioCtx: AudioContext | null = null;
  /** Phase 2 voice sync (§4 Path 3): one AnalyserNode on the Live
   *  AudioContext, created with the session's audio setup. Each
   *  scheduled model-audio source routes src → analyser → destination,
   *  so the analyser sees the gapless scheduled stream exactly as the
   *  user hears it. `playCursor` scheduling is untouched. Registered
   *  with the AURI analyser registry; unregistered on end(). */
  private outputAnalyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private captureNode: AudioWorkletNode | ScriptProcessorNode | null = null;
  private playSources = new Set<AudioBufferSourceNode>();
  private playCursor = 0;
  private resumptionHandle: string | null = null;
  private state: LiveVoiceState = "connecting";
  private ended = false;
  private reconnectAttempts = 0;
  /** Model the current (or last) connection uses — reconnects and
   * resumption stay on it; a pre-setup failure on the primary
   * switches this to the fallback model once. */
  private activeModel: LiveModel = LIVE_MODEL;
  private fallbackTried = false;
  /** True once the server confirmed setup for the current socket.
   * A close/error before this on the primary means the model never
   * started, so the fallback model gets its chance. */
  private setupComplete = false;
  private fallbackConnecting = false;
  private lastActivityAt = 0;
  private idleTimer: ReturnType<typeof setInterval> | null = null;
  private maxSessionTimer: ReturnType<typeof setTimeout> | null = null;
  private userTranscript = "";
  private modelTranscript = "";
  private pendingLangCheck: Lang | null = null;
  private lang: Lang;
  /** Mic gate: while the model is speaking, the mic stream is NOT sent
   * to the server — on a phone the speaker's own voice reaches the mic
   * and the server VAD reads it as the user interrupting, which cuts
   * Genie's reply mid-sentence. `micGateUntil` is the earliest time
   * mic frames may flow again after playback drains (echo tail). */
  private micGateUntil = 0;
  /** Set by a deliberate tap on the mic circle while Genie speaks:
   * the user means to interrupt, so mic frames flow again even while
   * the model is still generating (the server VAD then ends its turn
   * for real). Cleared on `interrupted`, `turnComplete`, or timeout. */
  private bargeInOpen = false;
  private bargeInTimer: ReturnType<typeof setTimeout> | null = null;
  /** Snapshot push that arrived while the model was speaking: held
   * back (a user-role turn injected mid-generation cuts the reply)
   * and sent when the turn completes. */
  private pendingSnapshot: string | null = null;
  /** The 9-min (or goAway) resumption fell due while the model was
   * speaking: held back until the turn completes instead of cutting
   * the reply to reconnect. A hard deadline reconnects regardless. */
  private resumptionPending = false;
  private resumptionDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
  /** How the last playback stop happened: an `interrupted` stop means
   * the user is speaking right now, so no echo-tail delay applies;
   * a natural drain gets the tail. Reset when new audio starts. */
  private lastPlaybackStopReason: "interrupt" | null = null;
  /** Connect generation (QA HIGH fix rounds 2–3): bumped by every
   * connectLive entry and by closeSessionOnly()/end(). A connect
   * that resolves after End/close/language-switch (ended) or after
   * a newer connect superseded it must close its socket instead of
   * assigning it — otherwise an orphan Live session (open mic
   * billing, model speaking into a dead panel) outlives the hang-up.
   * Symmetrically, a connect that REJECTS after a newer attempt
   * superseded it (onerror started the fallback, which went live,
   * then the original promise rejected) must not fail the session:
   * connectLive returns its generation as a sentinel and every
   * caller checks it before fail()/fallback. */
  private connectGen = 0;
  /** Clear pressed during a Live turn: the in-flight turn's
   * transcripts/audio are suppressed until turnComplete, so the
   * cleared conversation cannot re-push itself into the panel. */
  private suppressTurn = false;

  constructor(opts: GenieLiveOptions) {
    this.opts = opts;
    this.lang = opts.lang;
  }

  private setState(s: LiveVoiceState) {
    if (this.state === s) return;
    this.state = s;
    this.opts.callbacks.onState(s);
    this.debug();
  }

  /** Test-only: expose state + playback activity when the test hook is
   * present, so Playwright can prove barge-in stops playback and the
   * idle timer ends the session. No production effect. */
  private debug() {
    if (typeof window === "undefined" || !getTestHook()) return;
    (window as unknown as { __GENIE_LIVE_DEBUG__?: unknown }).__GENIE_LIVE_DEBUG__ = {
      state: this.state,
      model: this.activeModel,
      fallbackTried: this.fallbackTried,
      playing: this.playSources.size > 0,
      hasResumptionHandle: this.resumptionHandle !== null,
      gated: !this.micSendAllowed(),
      pendingSnapshot: this.pendingSnapshot !== null,
      resumptionPending: this.resumptionPending,
      bargeInOpen: this.bargeInOpen,
      suppressTurn: this.suppressTurn,
      ended: this.ended,
    };
  }

  /** May mic audio flow to the server right now? Closed while the
   * model is speaking or its audio is still playing (echo guard),
   * and for a short tail after playback drains — unless the user
   * deliberately tapped to interrupt (bargeInOpen). */
  private micSendAllowed(): boolean {
    if (this.ended || this.bargeInOpen) return !this.ended;
    if (this.state === "speaking" || this.playSources.size > 0) return false;
    return Date.now() >= this.micGateUntil;
  }

  /** One send site for mic audio (worklet + ScriptProcessor paths):
   * drops frames while the mic gate is closed — while the model is
   * speaking, the mic hears the speaker, and the server VAD would
   * read that echo as the user interrupting and cut the reply. */
  private sendMicAudio(pcm: Int16Array) {
    if (!this.session || !pcm.length || !this.micSendAllowed()) return;
    try {
      this.session.sendRealtimeInput({
        audio: { data: pcmToBase64(pcm), mimeType: `audio/pcm;rate=${LIVE_INPUT_RATE}` },
      });
    } catch {
      /* session closing */
    }
  }

  /** The user tapped the mic circle while Genie was speaking: stop
   * its reply at once and open the mic so their voice — not the
   * speaker's echo — reaches the server and ends the model's turn
   * for real. No-op when nothing is playing. */
  interruptByUser() {
    if (this.ended) return;
    if (this.state !== "speaking" && this.playSources.size === 0) return;
    this.stopPlayback("interrupt");
    this.setState("listening");
    this.touchActivity();
    this.bargeInOpen = true;
    if (this.bargeInTimer) clearTimeout(this.bargeInTimer);
    this.bargeInTimer = setTimeout(() => {
      this.bargeInOpen = false;
      this.debug();
    }, BARGE_IN_WINDOW_MS);
    this.debug();
  }

  private clearBargeIn() {
    this.bargeInOpen = false;
    if (this.bargeInTimer) {
      clearTimeout(this.bargeInTimer);
      this.bargeInTimer = null;
    }
  }

  private touchActivity() {
    this.lastActivityAt = Date.now();
  }

  /** Start the session: token -> mic -> Live connect. */
  async start(): Promise<void> {
    if (this.ended) return;
    this.setState("connecting");
    this.touchActivity();
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      !(window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) ||
      !window.WebSocket
    ) {
      this.fail("unsupported");
      return;
    }
    let tokenResult = await this.opts.fetchToken(LIVE_MODEL);
    if (this.ended) return;
    if (!tokenResult.token && tokenResult.error !== "no-key") {
      // Primary token could not be minted (rate limit / upstream):
      // the fallback model gets a token of its own before Talk gives
      // up on Live. A missing key would fail both, so skip straight
      // to the browser fallback in that case.
      this.fallbackTried = true;
      this.activeModel = LIVE_FALLBACK_MODEL;
      tokenResult = await this.opts.fetchToken(LIVE_FALLBACK_MODEL);
      if (this.ended) return;
    }
    if (!tokenResult.token) {
      this.fail(
        tokenResult.error === "rate-limited"
          ? "rate-limited"
          : tokenResult.error === "no-key"
            ? "no-key"
            : "unavailable",
      );
      return;
    }
    try {
      await this.startMic();
    } catch (e) {
      if (this.ended) return;
      const name = e instanceof Error ? e.name : "";
      this.fail(name === "NotAllowedError" || name === "SecurityError" ? "mic-denied" : "unsupported");
      return;
    }
    if (this.ended) return;
    const attempt = await this.connectLive(tokenResult.token, null);
    if (this.ended) return;
    if (!attempt.ok && attempt.gen === this.connectGen) {
      // Primary model refused the connection: one seamless retry on
      // the fallback model (fresh token locked to it, mic already up).
      // A superseded rejection (gen stale — onerror already started
      // the fallback, which may be live) falls through instead: the
      // newer attempt owns the session, and timers still arm below.
      if (this.activeModel === LIVE_MODEL && !this.fallbackTried) {
        const ok = await this.connectFallback();
        if (this.ended) return;
        if (!ok) return; // connectFallback already surfaced the failure
      } else {
        this.fail(isRateLimitError(attempt.error) ? "rate-limited" : "unavailable");
        return;
      }
    }
    if (this.ended) return; // End during connect: socket already closed
    // Test-only: expose the session so Playwright can drive engine
    // methods directly (pushSnapshot / interruptByUser) without going
    // through dashboard state changes. No production effect.
    if (getTestHook()) {
      (window as unknown as { __GENIE_LIVE_SESSION__?: GenieLiveSession }).__GENIE_LIVE_SESSION__ = this;
    }
    this.startTimers();
  }

  /** One seamless retry on the fallback model: fresh token locked to
   * it, no resumption handle (that belongs to the primary session).
   * Returns true when connected — or when a newer attempt superseded
   * this one and owns the outcome (the caller must not fail). On a
   * current-attempt failure surfaces the failure (Talk then falls
   * back to the browser voice) and returns false. */
  private async connectFallback(): Promise<boolean> {
    if (this.fallbackConnecting) return false;
    this.fallbackConnecting = true;
    this.fallbackTried = true;
    this.activeModel = LIVE_FALLBACK_MODEL;
    this.closeSessionOnly();
    // Sentinel for the token await: if a newer attempt bumps the
    // generation while the token is minting, it owns the session —
    // this attempt must neither connect over it nor fail it.
    const sentinelGen = this.connectGen;
    try {
      const tokenResult = await this.opts.fetchToken(LIVE_FALLBACK_MODEL);
      if (this.ended) return false;
      if (sentinelGen !== this.connectGen) return true; // superseded
      if (!tokenResult.token) {
        this.fail(
          tokenResult.error === "rate-limited"
            ? "rate-limited"
            : tokenResult.error === "no-key"
              ? "no-key"
              : "unavailable",
        );
        return false;
      }
      const attempt = await this.connectLive(tokenResult.token, null);
      if (this.ended) return false; // End during fallback connect
      if (attempt.gen !== this.connectGen) return true; // superseded: newer owns it
      if (!attempt.ok) {
        this.fail(isRateLimitError(attempt.error) ? "rate-limited" : "unavailable");
        return false;
      }
      this.touchActivity();
      this.debug();
      return true;
    } catch (e) {
      if (this.ended) return false;
      if (sentinelGen !== this.connectGen) return true; // superseded
      this.fail(isRateLimitError(e) ? "rate-limited" : "unavailable");
      return false;
    } finally {
      this.fallbackConnecting = false;
    }
  }

  private async connectLive(
    token: string,
    resumptionHandle: string | null,
  ): Promise<ConnectLiveResult> {
    if (this.ended) return { gen: this.connectGen, ok: false, error: new Error("ended") };
    const gen = ++this.connectGen;
    this.setupComplete = false;
    const config: Record<string, unknown> = {
      responseModalities: [Modality.AUDIO],
      systemInstruction: this.opts.systemInstruction,
      tools: this.opts.tools,
      sessionResumption: resumptionHandle ? { handle: resumptionHandle } : {},
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      // Primary only: MINIMAL thinking for near-instant replies
      // (LiveConnectConfig.thinkingConfig.thinkingLevel in the
      // @google/genai SDK types). The fallback model connects
      // without it, so a thinking-config rejection on the primary
      // can never take the fallback down with it.
      ...(this.activeModel === LIVE_MODEL
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
        : {}),
    };
    const callbacks = {
      onopen: () => {
        if (this.ended || gen !== this.connectGen) return;
        this.touchActivity();
        this.setState("listening");
      },
      onmessage: (msg: LiveServerMessage) => {
        if (this.ended || gen !== this.connectGen) return;
        this.handleMessage(msg);
      },
      onerror: (e: unknown) => {
        if (this.ended || gen !== this.connectGen) return;
        if (isRateLimitError(e) && this.setupComplete) {
          this.fail("rate-limited");
          return;
        }
        // Pre-setup error (incl. a primary rate limit): the fallback
        // model may still start — handleUnexpectedClose decides.
        this.handleUnexpectedClose();
      },
      onclose: () => {
        if (this.ended || gen !== this.connectGen) return;
        this.handleUnexpectedClose();
      },
    };
    const hook = getTestHook();
    let connected: LiveSessionLike;
    try {
      if (hook?.connect) {
        connected = await hook.connect({ model: this.activeModel, config, callbacks });
      } else {
        const ai = new GoogleGenAI({
          apiKey: token,
          httpOptions: { apiVersion: "v1beta" },
        });
        connected = (await ai.live.connect({
          model: this.activeModel,
          config: config as never,
          callbacks: callbacks as never,
        })) as unknown as LiveSessionLike;
      }
    } catch (e) {
      // QA HIGH round 3: never throw — return the generation
      // sentinel with the error, so a rejection that lands after a
      // newer attempt superseded this one (fallback already live)
      // is recognisable as stale and cannot fail the live session.
      return { gen, ok: false, error: e };
    }
    // QA HIGH: End/close/language-switch (or a superseding connect)
    // while the socket was opening — close the just-opened socket
    // and keep session null, never assign an orphan.
    if (this.ended || gen !== this.connectGen) {
      try {
        connected.close();
      } catch {
        /* ignore */
      }
      if (this.ended) this.session = null;
      this.debug();
      return { gen, ok: true, error: null };
    }
    this.session = connected;
    this.debug();
    return { gen, ok: true, error: null };
  }

  private handleMessage(msg: LiveServerMessage) {
    if (this.ended) return;
    const content = msg.serverContent;
    if (msg.setupComplete) {
      this.setupComplete = true;
      this.touchActivity();
      this.setState("listening");
      this.debug();
    }
    if (msg.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }
    if (msg.goAway) {
      // Server will end the call soon — resume proactively instead,
      // but not mid-reply: hold it until the turn completes (a
      // reconnect now would cut the reply to save the call).
      if (this.state === "speaking" || this.playSources.size > 0) {
        this.resumptionPending = true;
        this.armResumptionDeadline();
        this.debug();
      } else {
        void this.reconnectWithResumption();
      }
      return;
    }
    if (msg.toolCall?.functionCalls?.length) {
      this.touchActivity();
      void this.handleToolCalls(msg.toolCall.functionCalls);
    }
    if (content?.inputTranscription?.text && !this.suppressTurn) {
      const text = content.inputTranscription.text;
      this.touchActivity();
      this.userTranscript = (this.userTranscript + " " + text).trim();
      this.opts.callbacks.onUserTranscript(this.userTranscript, !!content.inputTranscription.finished);
    }
    if (content?.outputTranscription?.text && !this.suppressTurn) {
      const text = content.outputTranscription.text;
      this.touchActivity();
      this.modelTranscript = (this.modelTranscript + " " + text).trim();
      this.setState("speaking");
      this.opts.callbacks.onModelTranscript(this.modelTranscript, !!content.outputTranscription.finished);
    }
    const parts = content?.modelTurn?.parts ?? [];
    for (const part of parts) {
      const inline = (part as { inlineData?: { data?: string; mimeType?: string } }).inlineData;
      if (inline?.data && (inline.mimeType ?? "").startsWith("audio/") && !this.suppressTurn) {
        this.touchActivity();
        this.setState("speaking");
        this.playAudio(inline.data);
      }
    }
    if (content?.interrupted) {
      // A barge-in ends the cleared turn too: speech after Clear is
      // a new turn and must show normally.
      if (this.suppressTurn) {
        this.suppressTurn = false;
        this.userTranscript = "";
        this.modelTranscript = "";
      }
      // Barge-in: the user spoke over Genie — stop playback at once.
      // The mic gate opens immediately (no echo tail): the user is
      // speaking right now and their first words must not be dropped.
      this.clearBargeIn();
      this.stopPlayback("interrupt");
      this.setState("listening");
      this.touchActivity();
    }
    if (content?.turnComplete) {
      this.finishTurn();
    }
  }

  private finishTurn() {
    const suppressed = this.suppressTurn;
    this.suppressTurn = false;
    const user = suppressed ? "" : this.userTranscript.trim();
    const model = suppressed ? "" : this.modelTranscript.trim();
    this.userTranscript = "";
    this.modelTranscript = "";
    this.setState("listening");
    this.touchActivity();
    this.clearBargeIn();
    // A snapshot held back while the model spoke goes out now that
    // the turn is over — never injected mid-generation.
    if (this.pendingSnapshot) {
      const snap = this.pendingSnapshot;
      this.pendingSnapshot = null;
      this.sendSnapshotNow(snap);
    }
    // A resumption held back while the model spoke happens now.
    if (this.resumptionPending) {
      this.resumptionPending = false;
      if (this.resumptionDeadlineTimer) {
        clearTimeout(this.resumptionDeadlineTimer);
        this.resumptionDeadlineTimer = null;
      }
      void this.reconnectWithResumption();
    }
    if (!user && !model) return;
    this.opts.callbacks.onTurnComplete(user, model);
    // Language check after a toggle: if the model did not follow the
    // new language within one turn, reconnect with the new language in
    // the system instruction.
    if (this.pendingLangCheck) {
      const want = this.pendingLangCheck;
      this.pendingLangCheck = null;
      if (model && !this.modelTextMatchesLang(model, want)) {
        void this.reconnectWithInstruction();
      }
    }
  }

  private modelTextMatchesLang(text: string, lang: Lang): boolean {
    let te = 0;
    let gu = 0;
    for (const ch of text) {
      const c = ch.codePointAt(0) ?? 0;
      if (c >= 0x0c00 && c <= 0x0c7f) te++;
      else if (c >= 0x0a80 && c <= 0x0aff) gu++;
    }
    if (lang === "te") return te > 0 && te >= gu;
    if (lang === "gu") return gu > 0;
    return te === 0 && gu === 0;
  }

  private async handleToolCalls(
    calls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>,
  ) {
    const responses: Array<{ id?: string; name?: string; response?: Record<string, unknown> }> = [];
    for (const call of calls) {
      if (!call.name) continue;
      try {
        const result = await this.opts.onToolCall(call.name, call.args ?? {});
        if (this.ended) return; // End during tool call: no response
        responses.push({
          id: call.id,
          name: call.name,
          response: { output: result as Record<string, unknown> },
        });
      } catch {
        if (this.ended) return; // End during tool call: stop the loop
        responses.push({
          id: call.id,
          name: call.name,
          response: { error: "tool failed" },
        });
      }
    }
    if (responses.length && this.session && !this.ended) {
      try {
        this.session.sendToolResponse({ functionResponses: responses });
      } catch {
        /* session closing — the turn will end on its own */
      }
    }
  }

  /** Clear pressed in the panel during a Live turn: drop the
   * in-flight turn so it cannot re-push itself after the clear.
   * Transcripts/audio for the rest of this turn are suppressed
   * until turnComplete (or a barge-in interrupt); an idle Clear
   * suppresses nothing, so the next turn shows normally. Playback
   * of the cleared reply stops at once; the mic gate stays shut
   * (state remains "speaking") until the turn really ends. */
  discardCurrentTurn() {
    if (this.ended) return;
    const inFlight =
      this.state === "speaking" ||
      this.playSources.size > 0 ||
      this.userTranscript.trim() !== "" ||
      this.modelTranscript.trim() !== "";
    this.userTranscript = "";
    this.modelTranscript = "";
    if (inFlight) {
      this.suppressTurn = true;
      this.stopPlayback();
    }
    this.debug();
  }

  /** Language toggle mid-session: instruct in the new language + fresh
   * snapshot as context (no new turn). If the model ignores it for one
   * turn, finishTurn() reconnects with the new system instruction. */
  setLanguage(lang: Lang, systemInstruction: string, snapshotText: string) {
    this.lang = lang;
    this.opts.systemInstruction = systemInstruction;
    this.pendingLangCheck = lang;
    if (!this.session || this.ended) return;
    const instruction =
      lang === "te"
        ? "ఇక నుంచి తెలుగులో మాత్రమే జవాబివ్వండి."
        : lang === "gu"
          ? "હવેથી ફક્ત ગુજરાતીમાં જ જવાબ આપો."
          : "From now on, reply in English only.";
    try {
      this.session.sendClientContent({
        turns: [
          { role: "user", parts: [{ text: instruction }] },
          { role: "user", parts: [{ text: snapshotText }] },
        ],
        turnComplete: false,
      });
    } catch {
      /* session closing — the next connect uses the new instruction */
    }
  }

  /** Dashboard data refreshed mid-conversation: push the new snapshot.
   * Never injected while the model is generating — the server treats
   * a user-role turn as new user input and cuts the reply to answer
   * it. While the model speaks the snapshot is held and sent when the
   * turn completes (finishTurn). */
  pushSnapshot(snapshotText: string) {
    if (!this.session || this.ended) return;
    if (this.state === "speaking" || this.playSources.size > 0 || this.bargeInOpen) {
      this.pendingSnapshot = snapshotText;
      this.debug();
      return;
    }
    this.sendSnapshotNow(snapshotText);
  }

  /** Typed question from the Genie-first home screen (Dec 8, 2026):
   *  the home screen's text input is a user-directed exception to
   *  Talk-only. The text feeds the SAME Live pipeline as voice — a
   *  user-role turn, answered by the model from the same snapshot
   *  and tools, spoken back the same way. No-op while the model is
   *  generating (the caller retries); never injected mid-turn. */
  sendText(text: string): boolean {
    if (!this.session || this.ended) return false;
    if (this.state === "speaking" || this.playSources.size > 0) return false;
    try {
      this.session.sendClientContent({
        turns: [{ role: "user", parts: [{ text }] }],
        turnComplete: true,
      });
      this.touchActivity();
      return true;
    } catch {
      return false;
    }
  }

  private sendSnapshotNow(snapshotText: string) {
    if (!this.session || this.ended) return;
    try {
      this.session.sendClientContent({
        turns: [{ role: "user", parts: [{ text: snapshotText }] }],
        turnComplete: false,
      });
    } catch {
      /* session closing — ignore */
    }
  }

  private async reconnectWithResumption() {
    if (this.ended || this.reconnectAttempts >= 1) return;
    this.reconnectAttempts++;
    await this.reconnect();
  }

  private async reconnectWithInstruction() {
    if (this.ended) return;
    await this.reconnect();
  }

  private async reconnect() {
    if (this.ended) return;
    // Any reconnect consumes a pending resumption (the goAway /
    // max-session hold-back must not fire a second reconnect after
    // this one).
    this.resumptionPending = false;
    if (this.resumptionDeadlineTimer) {
      clearTimeout(this.resumptionDeadlineTimer);
      this.resumptionDeadlineTimer = null;
    }
    this.clearBargeIn();
    this.closeSessionOnly();
    this.stopPlayback();
    // Sentinel for the token await (same rule as connectFallback):
    // a newer attempt during token minting owns the session.
    const sentinelGen = this.connectGen;
    let tokenResult: LiveFetchTokenResult;
    try {
      tokenResult = await this.opts.fetchToken(this.activeModel);
    } catch (e) {
      if (this.ended || sentinelGen !== this.connectGen) return; // superseded
      this.fail(isRateLimitError(e) ? "rate-limited" : "unavailable");
      return;
    }
    if (this.ended || sentinelGen !== this.connectGen) return;
    if (!tokenResult.token) {
      this.fail(
        tokenResult.error === "rate-limited"
          ? "rate-limited"
          : tokenResult.error === "no-key"
            ? "no-key"
            : "unavailable",
      );
      return;
    }
    const attempt = await this.connectLive(tokenResult.token, this.resumptionHandle);
    if (this.ended) return; // End during reconnect: socket closed
    if (attempt.gen !== this.connectGen) return; // superseded: newer owns it
    if (!attempt.ok) {
      this.fail(isRateLimitError(attempt.error) ? "rate-limited" : "unavailable");
      return;
    }
    this.touchActivity();
  }

  private handleUnexpectedClose() {
    if (this.ended) return;
    // The primary socket died before setup completed — the model
    // never started (unknown model, thinking-config rejection, rate
    // limit): one seamless retry on the fallback model instead of
    // dropping to the browser voice.
    if (!this.setupComplete && this.activeModel === LIVE_MODEL && !this.fallbackTried) {
      void this.connectFallback();
      return;
    }
    if (this.fallbackConnecting) return; // onerror+onclose pair
    if (this.reconnectAttempts < 1 && this.resumptionHandle) {
      this.reconnectAttempts++;
      void this.reconnect();
      return;
    }
    this.fail("unavailable");
  }

  private startTimers() {
    if (this.ended) return; // never arm timers on an ended session
    const hook = getTestHook();
    const idleMs = this.opts.idleMs ?? hook?.idleMs ?? LIVE_IDLE_END_MS;
    if (this.idleTimer) clearInterval(this.idleTimer);
    this.idleTimer = setInterval(() => {
      if (this.ended) return;
      if (Date.now() - this.lastActivityAt > idleMs) {
        this.end("idle");
        this.opts.callbacks.onIdleEnd();
      }
    }, 1000);
    if (this.maxSessionTimer) clearTimeout(this.maxSessionTimer);
    const maxSessionMs = this.opts.maxSessionMs ?? hook?.maxSessionMs ?? LIVE_MAX_SESSION_MS;
    this.maxSessionTimer = setTimeout(() => {
      if (this.ended) return;
      // Never cut a reply to reconnect: if the model is speaking,
      // hold the resumption until the turn completes (finishTurn) —
      // with a hard deadline so a very long turn cannot run past the
      // server's session cap.
      if (this.state === "speaking" || this.playSources.size > 0) {
        this.resumptionPending = true;
        this.armResumptionDeadline();
        this.debug();
        return;
      }
      void this.reconnectWithResumption();
    }, maxSessionMs);
  }

  /** Hard deadline for a held-back resumption: reconnect regardless
   * once it fires, so a very long turn cannot outrun the server cap. */
  private armResumptionDeadline() {
    if (this.resumptionDeadlineTimer) clearTimeout(this.resumptionDeadlineTimer);
    this.resumptionDeadlineTimer = setTimeout(() => {
      this.resumptionDeadlineTimer = null;
      if (this.ended || !this.resumptionPending) return;
      this.resumptionPending = false;
      void this.reconnectWithResumption();
    }, RESUMPTION_GRACE_MS);
  }

  private async startMic(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    // QA HIGH: End/close while the mic prompt was up — stop the
    // just-granted tracks at once; the mic must never stay live
    // after hang-up. start() re-checks ended and returns.
    if (this.ended) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      return;
    }
    this.micStream = stream;
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      this.micStream = null;
      throw new Error("no AudioContext");
    }
    const ctx = new AC();
    this.audioCtx = ctx;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        /* resume on next gesture */
      }
    }
    if (this.ended) {
      this.teardownAudio(); // stop tracks + close ctx created post-End
      return;
    }
    // Phase 2 voice sync (§4 Path 3): one AnalyserNode on this
    // context, connected to the destination once. Model-audio sources
    // route through it in playAudio(); the capture node is untouched.
    try {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.connect(ctx.destination);
      this.outputAnalyser = analyser;
      registerAuriAnalyser("live", analyser);
    } catch {
      this.outputAnalyser = null;
    }
    const source = ctx.createMediaStreamSource(stream);
    let node: AudioWorkletNode | ScriptProcessorNode | null = null;
    try {
      const blob = new Blob([CAPTURE_WORKLET], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // AudioWorklet.addModule can hang forever in headless Chromium
        // (and on some devices): race it against a 5s timeout so a hung
        // load falls through to the ScriptProcessor path below instead
        // of stalling the Live session before it ever connects.
        await Promise.race([
          ctx.audioWorklet.addModule(url),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("AudioWorklet addModule timed out")), 5000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      if (this.ended) {
        this.teardownAudio();
        return;
      }
      const worklet = new AudioWorkletNode(ctx, "genie-capture");
      worklet.port.onmessage = (e: MessageEvent) => {
        if (this.ended || !this.session) return;
        const pcm = new Int16Array(e.data as ArrayBuffer);
        this.sendMicAudio(pcm);
      };
      node = worklet;
    } catch {
      if (this.ended) {
        // End during addModule (incl. its timeout): do not build a
        // capture node on a torn-down context.
        this.teardownAudio();
        return;
      }
      // AudioWorklet unavailable (older Safari) — ScriptProcessor fallback.
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const ratio = ctx.sampleRate / LIVE_INPUT_RATE;
      let carry = new Float32Array(0);
      let pos = 0;
      proc.onaudioprocess = (e) => {
        if (this.ended || !this.session) return;
        const input = e.inputBuffer.getChannelData(0);
        const merged = new Float32Array(carry.length + input.length);
        merged.set(carry, 0);
        merged.set(input, carry.length);
        carry = merged;
        const out: number[] = [];
        while (pos + 1 < carry.length) {
          const i = Math.floor(pos);
          const frac = pos - i;
          out.push(carry[i] + (carry[i + 1] - carry[i]) * frac);
          pos += ratio;
        }
        const consumed = Math.floor(pos);
        if (consumed > 0) {
          carry = carry.slice(consumed);
          pos -= consumed;
        }
        if (!out.length) return;
        const pcm = new Int16Array(out.length);
        for (let n = 0; n < out.length; n++) {
          const s = Math.max(-1, Math.min(1, out[n]));
          pcm[n] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        this.sendMicAudio(pcm);
      };
      node = proc;
    }
    if (this.ended) {
      this.teardownAudio();
      return;
    }
    if (node) {
      source.connect(node);
      // ScriptProcessor needs a destination connection to run; the
      // worklet does not, but connecting a zero-gain node is harmless
      // for both and keeps one code path.
      const silent = ctx.createGain();
      silent.gain.value = 0;
      node.connect(silent);
      silent.connect(ctx.destination);
      this.captureNode = node;
    }
  }

  private playAudio(base64: string) {
    if (!this.audioCtx || this.ended) return;
    // The user tapped to interrupt: the model is being cut off on
    // purpose — do not play its tail while the user takes the turn.
    if (this.bargeInOpen) return;
    const ctx = this.audioCtx;
    let pcm: Int16Array;
    try {
      pcm = base64ToPcm(base64);
    } catch {
      return;
    }
    if (!pcm.length) return;
    this.lastPlaybackStopReason = null;
    const buffer = ctx.createBuffer(1, pcm.length, LIVE_OUTPUT_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // Phase 2 voice sync (§4 Path 3): route through the session's
    // analyser when present, so AURI's mouth follows the real model
    // audio level. Falls back to a direct connection if the analyser
    // was never created.
    if (this.outputAnalyser) src.connect(this.outputAnalyser);
    else src.connect(ctx.destination);
    const startAt = Math.max(this.playCursor, ctx.currentTime + 0.02);
    try {
      src.start(startAt);
    } catch {
      return;
    }
    this.playCursor = startAt + buffer.duration;
    this.playSources.add(src);
    this.debug();
    src.onended = () => {
      this.playSources.delete(src);
      if (this.playSources.size === 0 && !this.bargeInOpen) {
        // Last model buffer drained: hold the mic gate a short tail
        // so the speaker echo dies before the mic opens again. No
        // tail after a barge-in stop — the user is speaking now.
        this.micGateUntil =
          Date.now() + (this.lastPlaybackStopReason === "interrupt" ? 0 : MIC_GATE_TAIL_MS);
      }
      this.debug();
    };
  }

  /** Barge-in / End: stop every scheduled playback buffer at once.
   * `reason` records how the stop happened, so the mic-gate tail
   * after the drain knows whether the user is speaking right now. */
  private stopPlayback(reason: "interrupt" | null = null) {
    this.lastPlaybackStopReason = reason;
    for (const src of this.playSources) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.playSources.clear();
    if (this.audioCtx) this.playCursor = this.audioCtx.currentTime;
    this.debug();
  }

  private closeSessionOnly() {
    // Invalidate any connect still in flight: when it resolves it
    // must close its socket instead of assigning an orphan.
    this.connectGen++;
    const s = this.session;
    this.session = null;
    if (s) {
      try {
        s.close();
      } catch {
        /* ignore */
      }
    }
  }

  private fail(kind: LiveFailureKind) {
    if (this.ended) return;
    this.end("failed");
    this.opts.callbacks.onFailure(kind);
  }

  /** Phase 2 (§4 Path 3): the session's output AnalyserNode, if one
   *  was created. The AURI controller reads it through the analyser
   *  registry instead; this getter exists for diagnostics/tests. */
  getAnalyser(): AnalyserNode | null {
    return this.outputAnalyser;
  }

  /** End everything: session, mic, audio, timers. One tap ends all voice. */
  end(_reason: "user" | "idle" | "failed" = "user") {
    if (this.ended) {
      this.setState("ended");
      return;
    }
    this.ended = true;
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.maxSessionTimer) {
      clearTimeout(this.maxSessionTimer);
      this.maxSessionTimer = null;
    }
    if (this.resumptionDeadlineTimer) {
      clearTimeout(this.resumptionDeadlineTimer);
      this.resumptionDeadlineTimer = null;
    }
    this.clearBargeIn();
    this.resumptionPending = false;
    this.pendingSnapshot = null;
    this.suppressTurn = false;
    this.stopPlayback();
    this.closeSessionOnly();
    this.teardownAudio();
    this.setState("ended");
  }

  /** Stop mic tracks, disconnect capture/analyser, close the audio
   * context. Used by end() and by startMic's post-await ended
   * re-checks (resources created after End already ran its own
   * teardown, so they must be torn down where they appear). */
  private teardownAudio() {
    // Phase 2 voice sync: unregister the output analyser so the
    // controller stops reading a dead session's node.
    if (this.outputAnalyser) {
      try {
        this.outputAnalyser.disconnect();
      } catch {
        /* ignore */
      }
      this.outputAnalyser = null;
      registerAuriAnalyser("live", null);
    }
    if (this.captureNode) {
      try {
        this.captureNode.disconnect();
      } catch {
        /* ignore */
      }
      this.captureNode = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      this.micStream = null;
    }
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      void ctx.close().catch(() => undefined);
    }
  }
}

/** The function tool the model can call for anything not in the snapshot. */
export const MARKET_SNAPSHOT_TOOL: FunctionDeclaration = {
  name: "getMarketSnapshot",
  description:
    "Get the latest IndiaInvest market snapshot from the app's live data: market regime, India VIX, top signals with entry/stop/target, best and worst sectors, the Analyst Take summary, and the paper-trading balance. Call this when the user asks about anything not already in the conversation context, or when you need fresh numbers. It costs nothing — it reads data already loaded in the app.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      symbols: {
        type: "array",
        items: { type: "string" },
        description: "Optional NSE symbols to look up (e.g. RELIANCE, TCS).",
      },
      include: {
        type: "array",
        items: { type: "string", enum: ["signals", "sectors", "analyst", "paper"] },
        description: "Optional sections to include. Omit for the full snapshot.",
      },
    },
  },
};

export function liveTools(): Tool[] {
  return [{ functionDeclarations: [MARKET_SNAPSHOT_TOOL, FUNDAMENTALS_TOOL, COMPARISON_TOOL, SCREEN_TOOL, SECTOR_TOOL, PAPER_TOOL, NEWS_TOOL, HEALTH_TOOL, RISK_TOOL, THESIS_TOOL] }];
}

/** Company Health: all eight health pillars with evidence and source. */
export const HEALTH_TOOL: FunctionDeclaration = {
  name: "getCompanyHealth",
  description:
    "Get the Company Health report for one Indian stock from the app's own data: eight pillars (trend & momentum, valuation, profitability, debt, cash flow, growth, ownership, volatility) each with a status, a plain-language evidence line, and its source (Yahoo Finance price data or Screener.in fundamentals). Pillars with no data report 'unknown' — never invented. Call this when the user asks whether a company is healthy, strong or weak, or what could go wrong with it. Cite each pillar's source and the as-of dates when you answer.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      ticker: { type: "string", description: "NSE symbol, e.g. RELIANCE, TCS." },
    },
    required: ["ticker"],
  },
};

/** Portfolio and watchlist risk flags. */
export const RISK_TOOL: FunctionDeclaration = {
  name: "getPortfolioRisk",
  description:
    "Get the Risk Detector report for the paper portfolio and the watchlists: concentration (single-stock and sector), volatility, drawdown vs average buy price, downtrends, stale data and idle cash — each flag with its numbers and a plain-language explanation. Call this when the user asks about risks in their portfolio, what could go wrong, or whether a holding is risky. Paper only — virtual money. Cite the numbers behind each flag.",
  parametersJsonSchema: { type: "object", properties: {} },
};

/** Thesis Tracker status: each thesis with its live check. */
export const THESIS_TOOL: FunctionDeclaration = {
  name: "getThesisStatus",
  description:
    "Get the Thesis Tracker status: every thesis the user wrote (why they bought, what would change their mind) checked against the stock's live data — price vs the demand zone, trend, score and price moves since the thesis was written. Returns the user's own words plus the review nudges. Call this when the user asks about their theses, whether a thesis still holds, or what changed since they bought. Only the user can mark a thesis broken — never do it for them.",
  parametersJsonSchema: { type: "object", properties: {} },
};

/** Fundamentals for one stock, from the app's Screener.in data. */
export const FUNDAMENTALS_TOOL: FunctionDeclaration = {
  name: "getFundamentals",
  description:
    "Get the fundamentals for one Indian stock from the app's own data (Screener.in: P/E, P/B, ROE, ROCE, dividend yield, market cap, sales/profit growth, margins, debt, free cash flow, promoter holding) plus its technicals (price, score, trend, zone, RSI, price vs moving averages). Call this when the user asks about a stock's fundamentals or its financials. If the fundamentals are not loaded, the result says so — never invent them. The result carries the source (Screener.in) and the as-of date — cite both when you answer.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      ticker: { type: "string", description: "NSE symbol, e.g. RELIANCE, TCS." },
    },
    required: ["ticker"],
  },
};

/** Two stocks side by side on the same fields. */
export const COMPARISON_TOOL: FunctionDeclaration = {
  name: "getComparison",
  description:
    "Compare two Indian stocks side by side on the same fields: technicals (price, score, trend, zone, RSI, price vs moving averages) and fundamentals (P/E, P/B, ROE, ROCE, growth, margins, debt, cash flow, promoter holding) when loaded. Call this when the user asks to compare two stocks. Each side carries its source and as-of date — cite both stocks' numbers with their sources.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      tickerA: { type: "string", description: "First NSE symbol, e.g. RELIANCE." },
      tickerB: { type: "string", description: "Second NSE symbol, e.g. TCS." },
    },
    required: ["tickerA", "tickerB"],
  },
};

/** A screen run over the app's real computed data. */
export const SCREEN_TOOL: FunctionDeclaration = {
  name: "screenStocks",
  description:
    "Run a screen over the app's real data and return the matching stocks. Technical filters (RSI, score, trend, zone, sector) cover all 200 stocks. P/E and ROE filters cover ONLY the stocks whose fundamentals the app has actually loaded — the result states how many that is, so say it honestly. Never present a screen result for a stock outside the returned matches. The result states its sources and coverage — cite them.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      maxPe: { type: "number", description: "Maximum P/E, e.g. 20." },
      minRoe: { type: "number", description: "Minimum ROE %, e.g. 15." },
      maxRsi: { type: "number", description: "Maximum RSI, e.g. 30." },
      minScore: { type: "number", description: "Minimum composite score, e.g. 70." },
      trend: { type: "string", enum: ["up", "flat", "down"] },
      zone: { type: "string", enum: ["demand", "supply", "mid"] },
      sector: { type: "string", description: "Sector name to limit the screen to." },
      maxResults: { type: "number", description: "How many matches to return (default 10, max 20)." },
    },
  },
};

/** One sector's detail. */
export const SECTOR_TOOL: FunctionDeclaration = {
  name: "getSector",
  description:
    "Get one sector's detail from the app's live data: day change, how many stocks are up/down, average score, and its best and weakest stocks. Call this when the user asks about a sector or why it moved. The result carries its source and as-of date — cite them.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      sector: { type: "string", description: "Sector name, e.g. Defence, Banking, IT." },
    },
    required: ["sector"],
  },
};

/** The paper-trading account in detail. */
export const PAPER_TOOL: FunctionDeclaration = {
  name: "getPaperPortfolio",
  description:
    "Get the paper-trading account in detail: cash, open positions with live prices and profit/loss, armed GTT triggers, and recent paper trades. Call this when the user asks how their paper portfolio is doing. Paper only — virtual money, no live orders. The result carries its source — cite it.",
  parametersJsonSchema: { type: "object", properties: {} },
};

/** Today's key market news headlines. */
export const NEWS_TOOL: FunctionDeclaration = {
  name: "getNews",
  description:
    "Get today's key market news headlines (quoted as published, with source and time). Call this when the user asks what news is driving the market, a stock or a sector. Quote headlines verbatim — do not translate them. Each headline carries its outlet and IST time — cite both.",
  parametersJsonSchema: { type: "object", properties: {} },
};

export function liveLangName(lang: Lang): string {
  return LANG_NAME[lang];
}
