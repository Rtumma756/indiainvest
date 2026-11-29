"use client";

/**
 * IndiaInvest Genie — floating helper, TWO modes only (redesigned Nov 29
 * after the user tested the first version on his phone: "very bad").
 *
 * TYPE mode: text chat only — input + send + suggestion chips, text
 * answers. No mic, no voice toggles, no per-bubble "Hear reply".
 *
 * TALK mode: a live call. Continuous recognition with interim results;
 * the user's turn ends on ~1.8s of silence after speech started, then
 * Genie answers out loud (the reply is also shown as text) and listening
 * resumes. While Genie speaks, recognition is PAUSED — it never listens
 * to its own voice. Chrome ends recognition on its own (~60s / onend),
 * so Talk mode auto-restarts listening while active. Errors show a short
 * friendly note and retry instead of dying silently. One big "End"
 * button stops everything: cancels speech, aborts recognition, exits
 * Talk mode.
 *
 * Language: the app toggle AND the switcher inside this panel both call
 * the same setLang, so they change everything — Genie replies,
 * recognition language (en-IN / te-IN / gu-IN), TTS voice, and every
 * Genie label. The greeting follows the current language too (it used to
 * stay in the language it was first written in, which made the toggle
 * look dead). Script auto-detection still applies: a Telugu-script
 * question gets a Telugu reply even in the English app.
 *
 * Text answers come from lib/genie.ts (client-side only, no API key, no
 * backend, no cost). Talk voice is Gemini Live first (lib/genie-live.ts,
 * free tier, ephemeral token from /api/genie-live-token — the key never
 * reaches the browser), falling back to the Web Speech API when Live is
 * not set up, busy, or fails — and the panel always says which path is
 * active, in plain words. Where the browser has no SpeechRecognition
 * (e.g. iOS Safari), Talk mode says so plainly and offers Type mode.
 * Real voice quality can only be confirmed on the user's own phone.
 */
import { useEffect, useRef, useState } from "react";
import { useLang } from "./LanguageProvider";
import {
  answerQuestion,
  buildLiveSnapshot,
  buildLiveSystemInstruction,
  detectLang,
  executeMarketSnapshot,
  SUGGESTIONS,
  type GenieContext,
} from "../lib/genie";
import { hasVoiceFor, pickVoice, speechLang } from "../lib/voice";
import { toSpeakableChunks } from "../lib/speakable";
import { playPcmAudio } from "../lib/audio-playback";
import {
  GenieLiveSession,
  liveTools,
  type LiveFailureKind,
  type LiveVoiceState,
} from "../lib/genie-live";
import { LANGS, type Lang } from "../lib/i18n";

const STORAGE_KEY = "indiainvest-genie-chat-v2";
/** Pre-redesign key — its stored greeting says "tap the mic", so it is
 * never loaded again; it is deleted on first load after the upgrade. */
const LEGACY_STORAGE_KEY = "indiainvest-genie-chat";
const MAX_MESSAGES = 50;
/** Silence after speech started that ends the user's turn in Talk mode. */
const SILENCE_MS = 1800;
/** Delay before restarting recognition after it ends on its own. */
const RESTART_MS = 400;
/** Consecutive recognition errors before auto-retry stops (tap the circle to retry). */
const MAX_AUTO_RETRIES = 3;

interface Msg {
  id: number;
  role: "user" | "genie";
  text: string;
  lang: Lang;
  greeting?: boolean;
  /** The user's question this Genie reply answers — kept so a language
   * toggle can re-derive the reply in the new language instead of
   * leaving stale-language text in the history. */
  q?: string;
  /** Talk-mode turn: kept in memory only for the session, never
   * persisted — one person's Talk conversation must not be readable
   * by the next person who opens Genie on this device. */
  talk?: boolean;
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string; isFinal: boolean }>>;
}

type RecognitionCtor = new () => RecognitionLike;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Voices load async — on iOS getVoices() is often empty on the first
 * call, so a reply must not conclude "no voice for this language"
 * until voiceschanged has had a chance to deliver the list.
 */
function getVoicesReady(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !window.speechSynthesis) return Promise.resolve([]);
  const have = window.speechSynthesis.getVoices();
  if (have.length) return Promise.resolve(have);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    const onChange = () => finish();
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    setTimeout(finish, 1500);
  });
}

function GenieLamp() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 15c-1.5 0-2.5 1-2.5 2.2 0 .9.6 1.6 1.4 1.9C5.7 19.7 7 20 9 20h7.5c2.8 0 4.5-1.6 4.5-3.6 0-1.9-1.6-3.2-3.6-3.2-.3-2.3-1.6-4.3-3.5-5.4.3-.5.5-1.1.5-1.8 0-1.7-1.3-3-3-3s-3 1.3-3 3c0 .6.2 1.2.5 1.7C7.3 9.4 6.3 12 6 15Z"
        fill="currentColor"
      />
      <path d="M13.5 3.5c.8-.4 1.7-.6 2.5-.4M15.5 5.5c.6.3 1 .9 1.1 1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

type Mode = "type" | "talk";

/** Which voice path is actually talking right now. Shown in the Talk
 * screen in plain words, so the user always knows what he is talking
 * to: "live" = Gemini Live, "browser" = the device voice, "text" =
 * Type mode / no voice path. */
type VoicePath = "live" | "browser" | "text";

/** Keys for the Talk state messages. The note is stored as a key, never as
 * a rendered string — like Genie replies, it is re-derived from the
 * current language on every render, so switching language mid-Talk
 * re-translates it instead of leaving the old language behind. */
type TalkNoteKey =
  | "micDenied"
  | "langNotSupported"
  | "retry"
  | "unsupported"
  | "cloudVoiceUnavailable"
  | "fallbackNoKey"
  | "fallbackRateLimited"
  | "fallbackFailed";
const TALK_NOTE_KEYS: Record<TalkNoteKey, string> = {
  micDenied: "genieMicDenied",
  langNotSupported: "genieLangNotSupported",
  retry: "genieTalkRetry",
  unsupported: "genieTalkUnsupported",
  cloudVoiceUnavailable: "genieCloudVoiceUnavailable",
  fallbackNoKey: "genieLiveFallbackNoKey",
  fallbackRateLimited: "genieLiveFallbackRateLimited",
  fallbackFailed: "genieLiveFallbackFailed",
};

/** Native name of a language, for the "{lang}" slot in the no-voice note. */
function nativeLangName(code: Lang): string {
  return code === "te" ? "తెలుగు" : code === "gu" ? "ગુજરાતી" : "English";
}

export default function Genie({ ctx, onOpenChange }: { ctx: GenieContext; onOpenChange?: (open: boolean) => void }) {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [mode, setMode] = useState<Mode>("type");
  const [messages, setMessages] = useState<Msg[]>([]);
  /** Talk turns for the CURRENT session only — in-memory, never
   * persisted. Talk is ephemeral: when the session ends (End button,
   * idle auto-end, mic-denied end, panel close, unmount) this list is
   * wiped, so a Talk conversation can never be read back by the next
   * person who opens Genie on this device. Type history lives in
   * `messages` and is persisted as before. */
  const [talkMessages, setTalkMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [talkUnsupported, setTalkUnsupported] = useState(false);
  // `lang` records which language a no-voice note is about (the reply
  // language), so the "{lang}" slot still names the right language after
  // a switch. All other keys need no extra data.
  const [talkNote, setTalkNote] = useState<{ key: TalkNoteKey; lang?: Lang } | null>(null);
  const [micDenied, setMicDenied] = useState(false);
  const [langUnsupported, setLangUnsupported] = useState(false);
  const [hearingId, setHearingId] = useState<number | null>(null);
  const [hearNote, setHearNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [voicePath, setVoicePath] = useState<VoicePath>("text");
  const [liveFreeExpanded, setLiveFreeExpanded] = useState(false);
  /** Live is configured (server key present), from a lightweight GET
   * on Talk entry that mints no token. The free-tier note shows
   * whenever this is true in Talk — even before mic permission is
   * granted, and even after a fallback to the browser voice. */
  const [liveConfigured, setLiveConfigured] = useState(false);

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const langRef = useRef(lang);
  langRef.current = lang;
  const modeRef = useRef<Mode>("type");
  const liveSessionRef = useRef<GenieLiveSession | null>(null);
  /** Which Talk engine is in use: "live" while a Live session is being
   * attempted or is running, "browser" after a Live fallback. The
   * mic-circle retry follows it — Live retries the Live session,
   * browser restarts recognition. */
  const talkEngineRef = useRef<"live" | "browser" | null>(null);
  /** Stop function for a cloud-TTS (Hear reply) playback in progress. */
  const cloudAudioStopRef = useRef<(() => void) | null>(null);
  /** Accumulated Live transcripts for the current turn — flushed to the
   * chat as messages when the model finishes the turn (or on End). */
  const liveUserTextRef = useRef("");
  const liveModelTextRef = useRef("");
  /** Last snapshot pushed to the Live session, so dashboard refreshes
   * only push when the data actually changed. */
  const lastSnapshotRef = useRef("");
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTokenRef = useRef(0);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalRef = useRef("");
  const interimRef = useRef("");
  const heardRef = useRef(false);
  const finalizingRef = useRef(false);
  const speakingRef = useRef(false);
  const micDeniedRef = useRef(false);
  const langUnsupportedRef = useRef(false);
  const errCountRef = useRef(0);
  /** The no-voice note is sticky: it must survive the listening resume
   * that follows a text-only reply, and clear only on the next finished
   * turn, entering Talk, or End. (Without this, startListening cleared
   * it the moment it was set and the user never saw it.) */
  const stickyNoteRef = useRef(false);
  const idRef = useRef(1);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Warm the TTS voice list (client-only; keeps the server prerender
  // and the first client render in agreement).
  useEffect(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener("voiceschanged", onVoices);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
    }
    return undefined;
  }, []);

  // Load persisted chat once, after mount. Only the versioned key is
  // read — the pre-redesign key is deleted so its stale greeting
  // ("tap the mic") can never show again.
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Msg[];
        if (Array.isArray(parsed) && parsed.length) {
          // Purge stored Talk turns from before this change. A stored
          // Genie reply with neither `q` nor `greeting` can only be a
          // Live Talk reply (Type replies always carry their question
          // in `q`; greetings carry `greeting`) — drop it together
          // with the user message directly before it (its Talk turn).
          // Browser-Talk turns cannot be told apart from Type turns
          // (they carry `q` like Type replies) and stay; from this
          // change on, no Talk text enters storage at all.
          const kept: Msg[] = [];
          for (const m of parsed) {
            if (m.role === "genie" && !m.greeting && m.q === undefined) {
              if (kept.length && kept[kept.length - 1].role === "user") kept.pop();
              continue;
            }
            kept.push(m);
          }
          setMessages(kept.slice(-MAX_MESSAGES));
          idRef.current = kept.length + 1;
        }
      }
    } catch {
      /* storage unavailable — start fresh */
    }
    setLoaded(true);
  }, []);

  // Persist chat (only after the initial load, so we never blank it).
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_MESSAGES)));
    } catch {
      /* ignore */
    }
  }, [messages, loaded]);

  // Language toggle re-renders the WHOLE panel: the greeting AND every
  // Genie reply are re-derived from the knowledge base in the new
  // language, so no stale-language text survives a toggle. The user's
  // own messages stay exactly as typed. (Root cause of the original
  // "toggle doesn't switch anything": replies were stored as rendered
  // strings with no way back to the question that produced them — now
  // every Genie reply keeps its original question in Msg.q.)
  // Runs on [lang] and again when the persisted chat finishes loading,
  // so a restored conversation opens in the current app language too.
  useEffect(() => {
    setMessages((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((m) => {
        if (m.role === "genie" && m.q !== undefined) {
          const { text } = answerQuestion(m.q, ctxRef.current, lang, lang);
          if (text !== m.text || m.lang !== lang) {
            changed = true;
            return { ...m, text, lang };
          }
          return m;
        }
        if (m.role === "genie" && m.greeting) {
          const text = t("genieGreeting");
          if (text !== m.text || m.lang !== lang) {
            changed = true;
            return { ...m, text, lang };
          }
          return m;
        }
        return m;
      });
      return changed ? next : prev;
    });
  }, [lang, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dashboard data refreshed mid-conversation (Live Talk): push the
  // new snapshot into the session — only when the data actually
  // changed, so a re-render never spams the model.
  useEffect(() => {
    const live = liveSessionRef.current;
    if (!live || modeRef.current !== "talk") return;
    const snapshot = buildLiveSnapshot(ctx, langRef.current);
    if (snapshot !== lastSnapshotRef.current) {
      lastSnapshotRef.current = snapshot;
      live.pushSnapshot(snapshot);
    }
  }, [ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, talkMessages, thinking, liveTranscript]);

  // Stop everything on unmount.
  useEffect(() => () => stopAll(), []); // eslint-disable-line react-hooks/exhaustive-deps

  function setModeBoth(m: Mode) {
    modeRef.current = m;
    setMode(m);
  }

  function pushMsg(role: Msg["role"], text: string, msgLang: Lang, greeting = false, q?: string) {
    const id = idRef.current++;
    setMessages((prev) => [
      ...prev.slice(-(MAX_MESSAGES - 1)),
      { id, role, text, lang: msgLang, greeting, q },
    ]);
    return id;
  }

  /** Talk-only counterpart of pushMsg: turns for the current Talk
   * session, kept in memory and wiped when the session ends. Never
   * persisted — `messages` (and its localStorage effect) only ever
   * receives Type-mode messages. */
  function pushTalkMsg(role: Msg["role"], text: string, msgLang: Lang) {
    const id = idRef.current++;
    setTalkMessages((prev) => [
      ...prev.slice(-(MAX_MESSAGES - 1)),
      { id, role, text, lang: msgLang, talk: true },
    ]);
    return id;
  }

  /** Flush accumulated Live transcripts into the current Talk
   * session's in-memory list (user turn first, then Genie's spoken
   * reply) — so the user still sees what was said during the call.
   * In-memory only: never into the persisted chat. The list is wiped
   * when the Talk session ends. No-op in browser Talk mode, where
   * turns already push messages directly. */
  function flushLiveTurn() {
    const user = liveUserTextRef.current.trim();
    const model = liveModelTextRef.current.trim();
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    if (user) pushTalkMsg("user", user, detectLang(user, langRef.current));
    if (model) pushTalkMsg("genie", model, langRef.current);
  }

  /** Cancel speech AND abort recognition, clear every voice timer. One tap ends all voice. */
  function stopAll() {
    // End of a Talk session: discard any un-flushed Live transcript
    // text and wipe the session's in-memory Talk turns. Talk is
    // ephemeral — nothing from it may survive into the persisted chat
    // or be visible to the next person who opens Genie.
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    setTalkMessages([]);
    liveSessionRef.current?.end();
    liveSessionRef.current = null;
    talkEngineRef.current = null;
    setVoicePath("text");
    setLiveFreeExpanded(false);
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    setListening(false);
    setSpeaking(false);
    setMicDenied(false);
    micDeniedRef.current = false;
    setLangUnsupported(false);
    langUnsupportedRef.current = false;
    setHearingId(null);
    setHearNote("");
    setLiveTranscript("");
    setTalkNote(null);
    stickyNoteRef.current = false;
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    finalizingRef.current = false;
    speakingRef.current = false;
    errCountRef.current = 0;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
    }
    utteranceRef.current = null;
    speakTokenRef.current++; // invalidate any in-flight chunk chain
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    for (const ref of [timerRef, speakTimerRef, silenceTimerRef, restartTimerRef]) {
      if (ref.current) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    }
    setThinking(false);
  }

  function scheduleRestart(ms: number) {
    if (restartTimerRef.current) return;
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      startListening();
    }, ms);
  }

  /**
   * Cloud voice (Gemini TTS, server-side route /api/genie-tts): the
   * fallback when the device has no voice for the reply's language.
   * The key never reaches the browser — the route returns audio only.
   * If the cloud voice is also unavailable (no key / 429), say so
   * plainly in that language and tell the user how to add the voice
   * on his phone (iOS Settings > Accessibility > Spoken Content >
   * Voices). When a native voice DOES exist, this is never called.
   */
  function speakViaCloud(text: string, replyLang: Lang, onDone?: () => void, onNoVoice?: () => void) {
    const speakable = toSpeakableChunks(text, replyLang).join(" ");
    fetch("/api/genie-tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: speakable, lang: replyLang }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`tts-${res.status}`);
        const data = (await res.json()) as { audio?: unknown; sampleRate?: unknown };
        if (typeof data?.audio !== "string" || !data.audio) throw new Error("tts-no-audio");
        setSpeaking(true);
        speakingRef.current = true;
        const stop = playPcmAudio(
          data.audio,
          typeof data.sampleRate === "number" ? data.sampleRate : 24000,
          () => {
            setSpeaking(false);
            speakingRef.current = false;
            cloudAudioStopRef.current = null;
            onDone?.();
          },
        );
        if (!stop) {
          setSpeaking(false);
          speakingRef.current = false;
          onDone?.();
          return;
        }
        cloudAudioStopRef.current = stop;
        if (typeof window !== "undefined") {
          (window as unknown as { __GENIE_CLOUD_TTS__?: unknown }).__GENIE_CLOUD_TTS__ = {
            played: true,
            lang: replyLang,
          };
        }
      })
      .catch(() => {
        stickyNoteRef.current = true;
        setTalkNote({ key: "cloudVoiceUnavailable", lang: replyLang });
        onNoVoice?.();
        onDone?.();
      });
  }

  /**
   * Speak a reply naturally: the written bubble keeps the full answer,
   * but the spoken version is first made speakable (numbers, %, ₹/crore
   * and tickers expanded into words in the reply's own language), then
   * spoken sentence by sentence as separate utterances with a short
   * pause between them, at a slightly slower rate (~0.9, 0.85 for
   * Gujarati). The best voice for the language is picked per utterance
   * (Natural/Enhanced/Premium first) — a Telugu/Gujarati reply is never
   * spoken through an English voice. If the device has no voice at all
   * for the reply language, the cloud voice is tried first (speakViaCloud
   * — Gemini TTS, server-side); only if that is also unavailable does
   * the panel say so honestly (in that language) and the reply stays
   * text-only. End/Stop invalidates the chunk token, so the chain stops
   * cleanly mid-reply.
   */
  function speak(text: string, replyLang: Lang, onDone?: () => void, onNoVoice?: () => void) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    if (speakTimerRef.current) {
      clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    const chunks = toSpeakableChunks(text, replyLang);
    const token = ++speakTokenRef.current;
    // Voices may still be loading (on iOS getVoices() is often empty
    // at first) — wait for them before deciding the device has none.
    // If End/Stop lands while waiting, the token is stale and nothing speaks.
    void getVoicesReady().then((voices) => {
      if (token !== speakTokenRef.current) return; // stopped while waiting
      if (!hasVoiceFor(voices, replyLang)) {
        // No native voice for this language (seen on the user's iPhone:
        // no gu-IN voice, so a Gujarati Hear reply played nothing).
        // Fall back to the cloud voice — never fail silently.
        speakViaCloud(text, replyLang, onDone, onNoVoice);
        return;
      }
      const rate = replyLang === "gu" ? 0.85 : 0.9;
      let idx = 0;
      setSpeaking(true);
      speakingRef.current = true;
    const finish = () => {
      if (speakTimerRef.current) {
        clearTimeout(speakTimerRef.current);
        speakTimerRef.current = null;
      }
      setSpeaking(false);
      speakingRef.current = false;
      utteranceRef.current = null;
      onDone?.();
    };
    const speakNext = () => {
      if (token !== speakTokenRef.current) return; // stopped / superseded
      if (idx >= chunks.length) {
        finish();
        return;
      }
      const chunk = chunks[idx++];
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = speechLang(replyLang);
      const voice = pickVoice(voices, replyLang);
      if (voice) {
        try {
          utter.voice = voice;
        } catch {
          /* a foreign voice object (e.g. a test stub) is rejected — the
             utterance still speaks in the right language without it */
        }
      }
      utter.rate = rate;
      utter.pitch = 1;
      utteranceRef.current = utter;
      const startedAt = Date.now();
      let done = false;
      const next = () => {
        if (done) return;
        done = true;
        if (speakTimerRef.current) {
          clearTimeout(speakTimerRef.current);
          speakTimerRef.current = null;
        }
        // Short pause between sentences, then the next chunk.
        speakTimerRef.current = setTimeout(speakNext, 250);
      };
      // Safety timer: if the browser never fires onend (headless, or no
      // voice installed), move on after an estimated duration instead of
      // hanging the Talk loop. An onend/onerror within half a second of
      // starting is ignored as spurious.
      const estimateMs = Math.min(30000, Math.max(2000, (chunk.length / 12) * 1000));
      speakTimerRef.current = setTimeout(next, estimateMs);
      utter.onend = () => {
        if (Date.now() - startedAt < 500) return;
        next();
      };
      utter.onerror = () => {
        if (Date.now() - startedAt < 500) return;
        next();
      };
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        next();
      }
    };
    speakNext();
    });
  }

  /** Stop a Hear-reply playback (the Stop label on the same button). */
  function stopHearing() {
    speakTokenRef.current++; // invalidate any in-flight chunk chain
    utteranceRef.current = null;
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    setSpeaking(false);
    speakingRef.current = false;
    setHearingId(null);
  }

  /**
   * Hear reply (Type mode): speak one Genie reply aloud in its own
   * language — the path for phones that cannot listen in that language
   * (or at all), and for anyone who typed but wants to hear the answer.
   * Tapping again stops it. When the device has no voice for the
   * language, the panel says so honestly in that language instead of
   * staying silently text-only.
   */
  function hearReply(m: Msg) {
    if (hearingId === m.id) {
      stopHearing();
      return;
    }
    setHearNote("");
    setHearingId(m.id);
    const langName = m.lang === "te" ? "తెలుగు" : m.lang === "gu" ? "ગુજરાતી" : "English";
    const clear = () => setHearingId((cur) => (cur === m.id ? null : cur));
    speak(m.text, m.lang, clear, () => {
      clear();
      setHearNote(t("genieCloudVoiceUnavailable").replace("{lang}", langName));
    });
  }

  function answer(text: string, speakReply: boolean, viaTalk = false) {
    const currentCtx = ctxRef.current;
    setThinking(true);
    timerRef.current = setTimeout(() => {
      const { text: reply, lang: outLang } = answerQuestion(text, currentCtx, langRef.current);
      setThinking(false);
      finalizingRef.current = false;
      setTalkNote(null); // any stale voice note is done once the reply lands
      if (viaTalk) pushTalkMsg("genie", reply, outLang);
      else pushMsg("genie", reply, outLang, false, text);
      if (speakReply) {
        speak(reply, outLang, () => {
          // Talk loop: once the reply finishes, listen for the next turn.
          if (modeRef.current === "talk") startListening();
        });
      }
    }, 450);
  }

  function send(text: string) {
    const q = text.trim();
    if (!q || thinking) return;
    stopHearing();
    setHearNote("");
    pushMsg("user", q, detectLang(q, langRef.current));
    setInput("");
    answer(q, false);
  }

  /** Start one listening pass in Talk mode. Recognition is paused while Genie speaks. */
  function startListening() {
    if (modeRef.current !== "talk") return;
    if (recognitionRef.current) return;
    if (micDeniedRef.current) return;
    if (langUnsupportedRef.current) return;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
      return;
    }
    const rec: RecognitionLike = new Ctor();
    rec.lang = speechLang(langRef.current);
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setListening(true);
    // A sticky note (no voice for this language) survives the resume;
    // a transient note (e.g. the retry note) clears once listening is
    // live again.
    if (!stickyNoteRef.current) setTalkNote(null);
    rec.onresult = (e) => {
      let newFinal = "";
      let newInterim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const transcript = r[0]?.transcript ?? "";
        if (!transcript) continue;
        if (r[0]?.isFinal) newFinal += transcript;
        else newInterim += transcript;
      }
      if (newFinal) {
        finalRef.current = (finalRef.current + " " + newFinal).trim();
        errCountRef.current = 0;
      }
      if (newInterim) interimRef.current = newInterim;
      if (newFinal || newInterim) {
        heardRef.current = true;
        errCountRef.current = 0;
        setLiveTranscript((finalRef.current + " " + interimRef.current).trim());
        // Reset the silence clock on every bit of speech — the turn ends
        // only after SILENCE_MS with nothing heard.
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(finalizeTurn, SILENCE_MS);
      }
    };
    rec.onerror = (e) => {
      recognitionRef.current = null;
      setListening(false);
      if (e.error === "aborted") return; // our own Stop/End — stay silent
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        micDeniedRef.current = true;
        setMicDenied(true);
        // A sticky fallback notice (Live failed, Talk is on the browser
        // voice) must survive: the status line already says the mic is
        // denied, and wiping the note would hide why Talk fell back.
        if (!stickyNoteRef.current) setTalkNote({ key: "micDenied" });
        return;
      }
      if (e.error === "language-not-supported") {
        // The phone cannot recognise this language (seen on iPhone in
        // Telugu/Gujarati) — say so plainly in that language and offer
        // Talk in English instead of retrying a dead end.
        langUnsupportedRef.current = true;
        setLangUnsupported(true);
        setTalkNote({ key: "langNotSupported" });
        return;
      }
      // no-speech / network / audio-capture: keep Talk alive, retry.
      errCountRef.current += 1;
      setTalkNote({ key: "retry" });
      if (modeRef.current === "talk" && errCountRef.current < MAX_AUTO_RETRIES) {
        scheduleRestart(1000);
      }
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      // Chrome ends recognition on its own — restart while Talk is active,
      // unless we are mid-turn (speaking) or finalizing a turn.
      if (
        modeRef.current === "talk" &&
        !speakingRef.current &&
        !finalizingRef.current &&
        !micDeniedRef.current &&
        !langUnsupportedRef.current
      ) {
        scheduleRestart(RESTART_MS);
      }
    };
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setTalkNote({ key: "retry" });
      if (modeRef.current === "talk" && errCountRef.current < MAX_AUTO_RETRIES) {
        scheduleRestart(1000);
      }
    }
  }

  /** Silence ended the user's turn: send what was heard to Genie. */
  function finalizeTurn() {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    const q = (finalRef.current + " " + interimRef.current).trim();
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    setLiveTranscript("");
    setTalkNote(null); // a finished turn clears any stale voice note
    stickyNoteRef.current = false;
    if (!q) {
      // Silence with no speech: just keep listening.
      if (modeRef.current === "talk" && !speakingRef.current) startListening();
      return;
    }
    if (modeRef.current !== "talk") return;
    finalizingRef.current = true;
    // Stop recognition before Genie speaks — it must not hear its own voice.
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    }
    setListening(false);
    pushTalkMsg("user", q, detectLang(q, langRef.current));
    answer(q, true, true);
  }

  /** Mint a Live token from the server route. The engine maps the
   * machine-readable error to its failure kinds. The key never
   * reaches the browser — the route returns a token only. */
  async function fetchLiveToken(): Promise<{ token?: string; error?: string }> {
    try {
      const res = await fetch("/api/genie-live-token", { method: "POST" });
      if (!res.ok) {
        if (res.status === 503) return { error: "no-key" };
        if (res.status === 429) return { error: "rate-limited" };
        return { error: "unavailable" };
      }
      const data = (await res.json()) as { token?: unknown };
      if (typeof data?.token !== "string" || !data.token) return { error: "unavailable" };
      return { token: data.token };
    } catch {
      return { error: "unavailable" };
    }
  }

  /** Live session failed (or the key isn't set up): say so plainly in
   * the current language and fall back to the browser voice — never a
   * silent downgrade. If the browser can't listen either, Talk says
   * that instead and offers Type mode. */
  function handleLiveFailure(kind: LiveFailureKind) {
    liveSessionRef.current = null;
    if (kind === "mic-denied") {
      micDeniedRef.current = true;
      setMicDenied(true);
      // Keep a sticky fallback notice if one is showing — the status
      // line already says the mic is denied.
      if (!stickyNoteRef.current) setTalkNote({ key: "micDenied" });
      return; // talkEngineRef stays "live" — the circle retries Live
    }
    if (kind === "unsupported") {
      talkEngineRef.current = null;
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
      return;
    }
    talkEngineRef.current = "browser";
    setVoicePath("browser");
    const noteKey =
      kind === "no-key"
        ? "fallbackNoKey"
        : kind === "rate-limited"
          ? "fallbackRateLimited"
          : "fallbackFailed";
    // The fallback notice must survive startListening() below (which
    // clears transient notes) — like the no-voice note, it is sticky
    // until the next finished turn. Without this the user never sees
    // why Talk is on the browser voice.
    stickyNoteRef.current = true;
    setTalkNote({ key: noteKey });
    if (getRecognitionCtor()) {
      startListening();
    } else {
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
    }
  }

  /** Start a Gemini Live Talk session. Failures surface through
   * onFailure -> handleLiveFailure (plain-language fallback). */
  function startLiveTalk() {
    talkEngineRef.current = "live";
    setVoicePath("live");
    const lang = langRef.current;
    const snapshot = buildLiveSnapshot(ctxRef.current, lang);
    lastSnapshotRef.current = snapshot;
    const session = new GenieLiveSession({
      fetchToken: fetchLiveToken,
      lang,
      systemInstruction: buildLiveSystemInstruction(snapshot, lang),
      tools: liveTools(),
      onToolCall: async (name, args) => {
        if (name !== "getMarketSnapshot") return { error: "unknown_tool" };
        return executeMarketSnapshot(ctxRef.current, args);
      },
      callbacks: {
        onState: (s: LiveVoiceState) => {
          if (s === "listening") {
            setListening(true);
            setSpeaking(false);
          } else if (s === "speaking") {
            setSpeaking(true);
            setListening(false);
          } else {
            setListening(false);
            setSpeaking(false);
          }
        },
        onUserTranscript: (text) => {
          liveUserTextRef.current = text;
          setLiveTranscript(text);
        },
        onModelTranscript: (text) => {
          liveModelTextRef.current = text;
        },
        onTurnComplete: (userText, modelText) => {
          // The turn is done: the accumulated transcripts become chat
          // messages (user first, then Genie's spoken reply).
          liveUserTextRef.current = userText;
          liveModelTextRef.current = modelText;
          setLiveTranscript("");
          setTalkNote(null);
          flushLiveTurn();
        },
        onFailure: (kind) => {
          if (modeRef.current !== "talk") return;
          handleLiveFailure(kind);
        },
        onIdleEnd: () => {
          // ~60 s of silence: the session ended itself. Return to Type
          // mode — an open mic bills input, so staying in Talk is not
          // an option.
          endTalk();
        },
      },
    });
    liveSessionRef.current = session;
    void session.start();
  }

  /** Language toggle. A toggle abandons the old-language Talk turn:
   * every trace of it is dropped, because Talk turns are transcripts
   * — they cannot be re-derived the way Type replies are (via the
   * stored question `q`), so they go away instead of showing
   * stale-language text in the new language's UI. In Live Talk the
   * session is ended and restarted fresh in the new language (the
   * model keeps no old-language turns in context). In browser Talk,
   * recognition restarts in the new language. In Type mode, nothing
   * extra — replies re-derive. */
  function switchLanguage(code: Lang) {
    langRef.current = code; // restarts below read the new language
    setLang(code);
    if (modeRef.current !== "talk") return;
    // Drop the old-language Talk turn: the live transcript line, the
    // accumulated turn text, the in-memory Talk history, and anything
    // in flight (a reply on its timer, a turn in its silence window,
    // speech in progress). Nothing in the old language may remain
    // visible anywhere in the panel after the toggle.
    setLiveTranscript("");
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    setTalkMessages([]);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (speakTimerRef.current) {
      clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    finalizingRef.current = false;
    setThinking(false);
    speakTokenRef.current += 1;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    utteranceRef.current = null;
    setSpeaking(false);
    speakingRef.current = false;
    // NOTE: the Talk note is deliberately NOT cleared here. It is
    // stored as a key and re-derived in the current language on every
    // render, so a fallback/mic-denied note survives the toggle and
    // re-translates (clearing it would wipe the notice instead).
    const live = liveSessionRef.current;
    if (live) {
      // End the old-language session and start a fresh one in the new
      // language — no old-language turns linger in the model's context.
      // end() fires no callbacks, so nothing races the restart.
      live.end();
      liveSessionRef.current = null;
      startLiveTalk();
      return;
    }
    if (talkEngineRef.current === "browser") {
      const rec = recognitionRef.current;
      if (rec) {
        recognitionRef.current = null;
        try {
          rec.abort();
        } catch {
          /* ignore */
        }
      }
      setListening(false);
      setTimeout(() => {
        if (modeRef.current === "talk" && talkEngineRef.current === "browser") startListening();
      }, 300);
    }
  }

  function enterTalk() {
    if (mode === "talk") return;
    stopHearing();
    setTalkNote(null);
    stickyNoteRef.current = false;
    setModeBoth("talk");
    setTalkUnsupported(false);
    micDeniedRef.current = false;
    setMicDenied(false);
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    errCountRef.current = 0;
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    setLiveTranscript("");
    // Every Talk session starts fresh: no trace of any earlier Talk
    // session is ever shown (the list is wiped on session end too).
    setTalkMessages([]);
    // Lightweight configured check (GET mints no token): the free-tier
    // note shows whenever Live is configured, even before the mic is
    // granted — a mic-denied browser must still see the Live path.
    setLiveConfigured(false);
    fetch("/api/genie-live-token", { method: "GET" })
      .then((r) => r.json())
      .then((d) => {
        if (modeRef.current === "talk")
          setLiveConfigured((d as { configured?: unknown }).configured === true);
      })
      .catch(() => undefined);
    // Live first (Gemini, free tier). If the key isn't set up, the
    // free tier is busy, or the session fails, Talk falls back to the
    // browser voice and says so plainly — never a silent downgrade.
    startLiveTalk();
  }

  /** The phone cannot listen in this language — switch to English Talk. */
  function talkInEnglish() {
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    setTalkNote(null);
    errCountRef.current = 0;
    switchLanguage("en");
  }

  function endTalk() {
    stopAll();
    setModeBoth("type");
  }

  function openPanel() {
    setOpen(true);
    // The compare tray hides while the Genie panel is open, so the
    // two fixed layers can never sit on top of each other.
    onOpenChange?.(true);
    setMinimized(false);
    if (!messages.length) pushMsg("genie", t("genieGreeting"), langRef.current, true);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  function closePanel() {
    stopAll();
    setModeBoth("type");
    setOpen(false);
    onOpenChange?.(false);
  }

  const langNative = LANGS.find((l) => l.code === lang)?.native ?? "English";
  // The Talk note is derived from the current language on every render:
  // switching language while a note is showing re-translates it. The
  // no-voice note names the language it is about (the reply language),
  // not the UI language.
  const talkNoteText = !talkNote
    ? ""
    : talkNote.key === "cloudVoiceUnavailable"
      ? t("genieCloudVoiceUnavailable").replace("{lang}", nativeLangName(talkNote.lang ?? lang))
      : t(TALK_NOTE_KEYS[talkNote.key]);
  // When the mic is denied, or the phone cannot recognise the current
  // language, the status must say so — it used to keep saying
  // "Listening…" while the red banner said otherwise.
  const talkStatus = talkUnsupported
    ? talkNoteText
    : micDenied
      ? t("genieMicDeniedStatus")
      : langUnsupported
        ? t("genieLangNotSupportedStatus")
        : thinking
          ? t("genieThinking")
          : speaking
            ? `${t("genieTalkSpeaking")} · ${langNative}`
            : `${t("genieListening")} · ${langNative}`;

  return (
    <>
      {!open && (
        <button
          type="button"
          className="genie-fab no-print"
          onClick={openPanel}
          aria-label={t("genieAsk")}
          data-testid="genie-fab"
        >
          <GenieLamp />
          <span>{t("genieAsk")}</span>
        </button>
      )}

      {open && (
        <section
          className={`genie-panel no-print ${minimized ? "genie-minimized" : ""}`}
          role="dialog"
          aria-label={t("genieTitle")}
          data-testid="genie-panel"
        >
          <div className="genie-header">
            <span className="genie-header-title">
              <GenieLamp /> {t("genieTitle")}
              {mode === "talk" && <span className="badge bg-danger ms-2">{t("genieTalk")}</span>}
            </span>
            <span className="d-flex align-items-center gap-1">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setMinimized((m) => !m)}
                aria-label={t("genieMinimize")}
                data-testid="genie-minimize"
              >
                {minimized ? "▢" : "—"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={closePanel}
                aria-label={t("genieClose")}
                data-testid="genie-close"
              >
                ✕
              </button>
            </span>
          </div>

          {!minimized && (
            <>
              <div className="genie-mode-row">
                <div className="btn-group genie-mode-switch" role="group" aria-label={t("genieTitle")}>
                  <button
                    type="button"
                    className={`btn btn-sm ${mode === "type" ? "btn-success active" : "btn-outline-secondary"}`}
                    onClick={() => {
                      if (mode === "talk") endTalk();
                    }}
                    aria-pressed={mode === "type"}
                    data-testid="genie-mode-type"
                  >
                    {t("genieType")}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${mode === "talk" ? "btn-success active" : "btn-outline-secondary"}`}
                    onClick={enterTalk}
                    aria-pressed={mode === "talk"}
                    data-testid="genie-mode-talk"
                  >
                    {t("genieTalk")}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => {
                    stopHearing();
                    setHearNote("");
                    // Cancel anything in flight so it cannot land after
                    // the clear: a reply still on its 450ms timer, a Talk
                    // turn waiting out its silence window, and un-flushed
                    // Live transcript text (flushed on endTalk otherwise).
                    // Clearing only the list left those to re-appear.
                    if (timerRef.current) {
                      clearTimeout(timerRef.current);
                      timerRef.current = null;
                    }
                    if (silenceTimerRef.current) {
                      clearTimeout(silenceTimerRef.current);
                      silenceTimerRef.current = null;
                    }
                    setThinking(false);
                    finalizingRef.current = false;
                    finalRef.current = "";
                    interimRef.current = "";
                    heardRef.current = false;
                    setLiveTranscript("");
                    liveUserTextRef.current = "";
                    liveModelTextRef.current = "";
                    try {
                      localStorage.removeItem(STORAGE_KEY);
                    } catch {
                      /* ignore */
                    }
                    setMessages([]);
                    setTalkMessages([]);
                    // The greeting goes to the list that is visible: in
                    // Talk mode the panel shows the in-memory Talk list,
                    // so a greeting pushed only to the persisted list
                    // would leave the Talk view empty after a clear.
                    if (modeRef.current === "talk") pushTalkMsg("genie", t("genieGreeting"), langRef.current);
                    else pushMsg("genie", t("genieGreeting"), langRef.current, true);
                  }}
                  data-testid="genie-clear"
                >
                  {t("genieClear")}
                </button>
              </div>

              <div className="genie-lang-row">
                <span className="small text-secondary">{t("genieLanguage")}</span>
                <div className="btn-group btn-group-sm" role="group" aria-label={t("genieLanguage")}>
                  {LANGS.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      className={`btn ${lang === l.code ? "btn-success active" : "btn-outline-secondary"}`}
                      onClick={() => switchLanguage(l.code)}
                      aria-pressed={lang === l.code}
                      data-testid="genie-lang"
                    >
                      {l.native}
                    </button>
                  ))}
                </div>
              </div>

              {mode === "talk" && (
                <div className="genie-talk-status" data-testid="genie-talk-status">
                  <div className="genie-voice-path" data-testid="genie-voice-path">
                    {voicePath === "live"
                      ? t("genieVoicePathLive")
                      : voicePath === "browser"
                        ? t("genieVoicePathBrowser")
                        : t("genieVoicePathText")}
                  </div>
                  {liveConfigured && (
                    <div className="genie-live-note" data-testid="genie-live-free-note">
                      {t("genieLiveFreeNote")}{" "}
                      <button
                        type="button"
                        className="genie-live-more"
                        onClick={() => setLiveFreeExpanded((v) => !v)}
                        aria-expanded={liveFreeExpanded}
                        data-testid="genie-live-free-more"
                      >
                        {t("genieLiveFreeMore")}
                      </button>
                      {liveFreeExpanded && (
                        <div className="genie-live-details">{t("genieLiveFreeDetails")}</div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className={`genie-listen-circle ${listening ? "genie-listening-on" : speaking ? "genie-speaking-on" : micDenied ? "genie-mic-denied" : ""}`}
                    onClick={() => {
                      if (speaking) return;
                      if (micDeniedRef.current || langUnsupportedRef.current) {
                        // Tapping the circle retries the mic: clear the
                        // denied / unsupported flags and start listening
                        // again. If the browser still refuses, onerror
                        // fires and the state comes back with its note.
                        // In Live mode the retry re-starts the Live
                        // session; after a Live fallback it restarts
                        // browser recognition.
                        micDeniedRef.current = false;
                        setMicDenied(false);
                        langUnsupportedRef.current = false;
                        setLangUnsupported(false);
                        errCountRef.current = 0;
                        if (talkEngineRef.current === "live") {
                          startLiveTalk();
                        } else {
                          startListening();
                        }
                        return;
                      }
                      if (talkEngineRef.current === "live") {
                        if (!liveSessionRef.current) startLiveTalk();
                        return;
                      }
                      if (!listening) startListening();
                    }}
                    aria-label={talkStatus}
                    data-testid="genie-listen-circle"
                  >
                    🎙️
                  </button>
                  <div className="genie-talk-state">{talkStatus}</div>
                  <div className="genie-transcript" data-testid="genie-transcript">
                    {liveTranscript ? `“${liveTranscript}”` : " "}
                  </div>
                  {talkNoteText && !talkUnsupported && (
                    <div className="genie-talk-note" data-testid="genie-talk-note">
                      {talkNoteText}
                    </div>
                  )}
                  {langUnsupported && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={talkInEnglish}
                      data-testid="genie-talk-english"
                    >
                      {t("genieTalkInEnglish")}
                    </button>
                  )}
                  {talkUnsupported && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => endTalk()}
                      data-testid="genie-use-type"
                    >
                      {t("genieSwitchToType")}
                    </button>
                  )}
                </div>
              )}

              <div className="genie-messages" data-testid="genie-messages">
                {(mode === "talk" ? talkMessages : messages).map((m) => (
                  <div key={m.id} className={`genie-msg ${m.role === "user" ? "genie-msg-user" : "genie-msg-genie"}`}>
                    <div className="genie-msg-text">{m.text}</div>
                    {m.role === "genie" && mode === "type" && (
                      <button
                        type="button"
                        className="genie-hear"
                        onClick={() => hearReply(m)}
                        data-testid="genie-hear"
                        aria-label={hearingId === m.id ? t("genieStopHearing") : t("genieHearReply")}
                      >
                        {hearingId === m.id ? `■ ${t("genieStopHearing")}` : `🔊 ${t("genieHearReply")}`}
                      </button>
                    )}
                  </div>
                ))}
                {thinking && (
                  <div className="genie-msg genie-msg-genie" data-testid="genie-thinking">
                    <div className="genie-msg-text">
                      <span className="genie-dots">
                        <span>.</span>
                        <span>.</span>
                        <span>.</span>
                      </span>{" "}
                      {t("genieThinking")}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {mode === "type" && (
                <>
                  {hearNote && (
                    <div className="genie-talk-note px-2" data-testid="genie-hear-note">
                      {hearNote}
                    </div>
                  )}
                  <div className="genie-chips">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="btn btn-sm btn-outline-success genie-chip"
                        onClick={() => send(s.q[lang])}
                        disabled={thinking}
                        data-testid="genie-chip"
                      >
                        {s.label[lang]}
                      </button>
                    ))}
                  </div>

                  <form
                    className="genie-input-row d-flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      send(input);
                    }}
                  >
                    <input
                      ref={inputRef}
                      type="text"
                      className="form-control form-control-sm"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={t("geniePlaceholder")}
                      aria-label={t("geniePlaceholder")}
                      data-testid="genie-input"
                    />
                    <button type="submit" className="btn btn-sm btn-success" disabled={!input.trim() || thinking} data-testid="genie-send">
                      ➤
                    </button>
                  </form>
                </>
              )}

              {mode === "talk" && (
                <button
                  type="button"
                  className="btn btn-danger w-100 genie-end"
                  onClick={endTalk}
                  data-testid="genie-end"
                >
                  ■ {t("genieEndCall")}
                </button>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
