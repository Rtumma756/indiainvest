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
 * backend, no cost). Voice is the Web Speech API only, also free. Where
 * the browser has no SpeechRecognition (e.g. iOS Safari), Talk mode says
 * so plainly and offers Type mode. Real voice quality can only be
 * confirmed on the user's own phone.
 */
import { useEffect, useRef, useState } from "react";
import { useLang } from "./LanguageProvider";
import {
  answerQuestion,
  detectLang,
  SUGGESTIONS,
  type GenieContext,
} from "../lib/genie";
import { hasVoiceFor, pickVoice, speechLang } from "../lib/voice";
import { toSpeakableChunks } from "../lib/speakable";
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

/** Keys for the Talk state messages. The note is stored as a key, never as
 * a rendered string — like Genie replies, it is re-derived from the
 * current language on every render, so switching language mid-Talk
 * re-translates it instead of leaving the old language behind. */
type TalkNoteKey = "micDenied" | "langNotSupported" | "retry" | "unsupported" | "noVoice";
const TALK_NOTE_KEYS: Record<TalkNoteKey, string> = {
  micDenied: "genieMicDenied",
  langNotSupported: "genieLangNotSupported",
  retry: "genieTalkRetry",
  unsupported: "genieTalkUnsupported",
  noVoice: "genieNoVoice",
};

/** Native name of a language, for the "{lang}" slot in the no-voice note. */
function nativeLangName(code: Lang): string {
  return code === "te" ? "తెలుగు" : code === "gu" ? "ગુજરાતી" : "English";
}

export default function Genie({ ctx }: { ctx: GenieContext }) {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [mode, setMode] = useState<Mode>("type");
  const [messages, setMessages] = useState<Msg[]>([]);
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

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const langRef = useRef(lang);
  langRef.current = lang;
  const modeRef = useRef<Mode>("type");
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
          setMessages(parsed.slice(-MAX_MESSAGES));
          idRef.current = parsed.length + 1;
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, thinking, liveTranscript]);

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

  /** Cancel speech AND abort recognition, clear every voice timer. One tap ends all voice. */
  function stopAll() {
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
   * Speak a reply naturally: the written bubble keeps the full answer,
   * but the spoken version is first made speakable (numbers, %, ₹/crore
   * and tickers expanded into words in the reply's own language), then
   * spoken sentence by sentence as separate utterances with a short
   * pause between them, at a slightly slower rate (~0.9, 0.85 for
   * Gujarati). The best voice for the language is picked per utterance
   * (Natural/Enhanced/Premium first) — a Telugu/Gujarati reply is never
   * spoken through an English voice. If the device has no voice at all
   * for the reply language, the panel says so honestly (in that
   * language) and the reply stays text-only. End/Stop invalidates the
   * chunk token, so the chain stops cleanly mid-reply.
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
        stickyNoteRef.current = true;
        setTalkNote({ key: "noVoice", lang: replyLang });
        onNoVoice?.();
        onDone?.();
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
      setHearNote(t("genieNoVoice").replace("{lang}", langName));
    });
  }

  function answer(text: string, speakReply: boolean) {
    const currentCtx = ctxRef.current;
    setThinking(true);
    timerRef.current = setTimeout(() => {
      const { text: reply, lang: outLang } = answerQuestion(text, currentCtx, langRef.current);
      setThinking(false);
      finalizingRef.current = false;
      setTalkNote(null); // any stale voice note is done once the reply lands
      pushMsg("genie", reply, outLang, false, text);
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
        setTalkNote({ key: "micDenied" });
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
    pushMsg("user", q, detectLang(q, langRef.current));
    answer(q, true);
  }

  function enterTalk() {
    if (mode === "talk") return;
    stopHearing();
    const Ctor = getRecognitionCtor();
    setTalkNote(null);
    stickyNoteRef.current = false;
    setModeBoth("talk");
    if (!Ctor) {
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
      return;
    }
    setTalkUnsupported(false);
    micDeniedRef.current = false;
    setMicDenied(false);
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    errCountRef.current = 0;
    startListening();
  }

  /** The phone cannot listen in this language — switch to English Talk. */
  function talkInEnglish() {
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    setTalkNote(null);
    errCountRef.current = 0;
    setLang("en");
    // setLang re-renders first; start listening once the language ref
    // has followed, so recognition is created with lang en-IN.
    setTimeout(() => {
      if (modeRef.current === "talk") startListening();
    }, 400);
  }

  function endTalk() {
    stopAll();
    setModeBoth("type");
  }

  function openPanel() {
    setOpen(true);
    setMinimized(false);
    if (!messages.length) pushMsg("genie", t("genieGreeting"), langRef.current, true);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  function closePanel() {
    stopAll();
    setModeBoth("type");
    setOpen(false);
  }

  const langNative = LANGS.find((l) => l.code === lang)?.native ?? "English";
  // The Talk note is derived from the current language on every render:
  // switching language while a note is showing re-translates it. The
  // no-voice note names the language it is about (the reply language),
  // not the UI language.
  const talkNoteText = !talkNote
    ? ""
    : talkNote.key === "noVoice"
      ? t("genieNoVoice").replace("{lang}", nativeLangName(talkNote.lang ?? lang))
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
                    try {
                      localStorage.removeItem(STORAGE_KEY);
                    } catch {
                      /* ignore */
                    }
                    setMessages([]);
                    pushMsg("genie", t("genieGreeting"), langRef.current, true);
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
                      onClick={() => setLang(l.code)}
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
                        micDeniedRef.current = false;
                        setMicDenied(false);
                        langUnsupportedRef.current = false;
                        setLangUnsupported(false);
                        errCountRef.current = 0;
                        startListening();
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
                {messages.map((m) => (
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
