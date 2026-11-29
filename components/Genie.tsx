"use client";

/**
 * IndiaInvest Genie — floating helper (text + live voice).
 *
 * Text chat: keyword/intent answers from lib/genie.ts, in English, Telugu
 * or Gujarati, with the reply language auto-detected from the question's
 * script. Voice: Web Speech API only — SpeechRecognition for input,
 * speechSynthesis for output. Both are browser-provided and free; no API
 * key, no backend call, no cost.
 *
 * Talk-live loop: listen -> answer out loud -> listen again, until Stop.
 * Stop is the hard guarantee: it cancels any in-progress speech
 * (speechSynthesis.cancel) AND aborts recognition (recognition.abort)
 * immediately, and clears the live flag so nothing restarts. This is
 * deliberate — on the Interview Prep Coach app the user reported voice
 * capture and Stop not working on his phone, so Stop here must genuinely
 * end everything in one tap.
 *
 * Where the browser has no SpeechRecognition (e.g. iOS Safari) the mic
 * button stays visible and explains, in the user's language, that voice
 * is not supported there — it is never a dead button, and text chat
 * keeps working.
 */
import { useEffect, useRef, useState } from "react";
import { useLang } from "./LanguageProvider";
import {
  answerQuestion,
  detectLang,
  SUGGESTIONS,
  type GenieContext,
} from "../lib/genie";
import type { Lang } from "../lib/i18n";

const STORAGE_KEY = "indiainvest-genie-chat";
const MAX_MESSAGES = 50;

interface Msg {
  id: number;
  role: "user" | "genie";
  text: string;
  lang: Lang;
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

function speechLang(lang: Lang): string {
  return lang === "te" ? "te-IN" : lang === "gu" ? "gu-IN" : "en-IN";
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const prefs =
    lang === "te" ? ["te-in", "te"] : lang === "gu" ? ["gu-in", "gu"] : ["en-in", "en-gb", "en-us", "en"];
  for (const p of prefs) {
    const v = voices.find((voice) => voice.lang.toLowerCase().startsWith(p));
    if (v) return v;
  }
  return null;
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

export default function Genie({ ctx }: { ctx: GenieContext }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [live, setLive] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const langRef = useRef(lang);
  langRef.current = lang;
  const liveRef = useRef(false);
  const voiceRepliesRef = useRef(false);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(1);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Voice support is a client-only fact: check after mount so the
  // server-prerendered HTML and the first client render agree.
  useEffect(() => {
    setVoiceSupported(!!getRecognitionCtor());
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener("voiceschanged", onVoices);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
    }
    return undefined;
  }, []);

  // Load persisted chat once, after mount.
  useEffect(() => {
    try {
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, thinking, interim]);

  // Stop everything on unmount / panel close.
  useEffect(() => () => stopAll(), []); // eslint-disable-line react-hooks/exhaustive-deps

  function pushMsg(role: Msg["role"], text: string, msgLang: Lang) {
    const id = idRef.current++;
    setMessages((prev) => [...prev.slice(-(MAX_MESSAGES - 1)), { id, role, text, lang: msgLang }]);
    return id;
  }

  /** Cancel speech AND abort recognition, clear the live loop. One tap ends all voice. */
  function stopAll() {
    liveRef.current = false;
    setLive(false);
    setListening(false);
    setSpeaking(false);
    setInterim("");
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
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setThinking(false);
  }

  function speak(text: string, replyLang: Lang, onDone?: () => void) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = speechLang(replyLang);
    const voice = pickVoice(replyLang);
    if (voice) utter.voice = voice;
    utter.rate = 1;
    utteranceRef.current = utter;
    setSpeaking(true);
    utter.onend = () => {
      setSpeaking(false);
      utteranceRef.current = null;
      onDone?.();
    };
    utter.onerror = () => {
      setSpeaking(false);
      utteranceRef.current = null;
      onDone?.();
    };
    window.speechSynthesis.speak(utter);
  }

  function answer(text: string, fromVoice: boolean) {
    const replyLang = detectLang(text, langRef.current);
    const currentCtx = ctxRef.current;
    setThinking(true);
    timerRef.current = setTimeout(() => {
      const { text: reply, lang: outLang } = answerQuestion(text, currentCtx, langRef.current);
      setThinking(false);
      pushMsg("genie", reply, outLang);
      const shouldSpeak = fromVoice || liveRef.current || voiceRepliesRef.current;
      if (shouldSpeak) {
        speak(reply, outLang, () => {
          // Talk-live loop: once the reply finishes, listen for the follow-up.
          if (liveRef.current) startListening(true);
        });
      }
    }, 450);
  }

  function send(text: string, fromVoice = false) {
    const q = text.trim();
    if (!q || thinking) return;
    pushMsg("user", q, detectLang(q, langRef.current));
    setInput("");
    setInterim("");
    answer(q, fromVoice);
  }

  /** Start one listening pass. `forLive` = restart after the reply in talk-live mode. */
  function startListening(forLive: boolean) {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      pushMsg("genie", t("genieVoiceUnsupported"), langRef.current);
      return;
    }
    if (recognitionRef.current) return; // already listening
    const rec: RecognitionLike = new Ctor();
    rec.lang = speechLang(langRef.current);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setListening(true);
    setInterim("");
    rec.onresult = (e) => {
      let finalText = "";
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r[0]?.isFinal) finalText += r[0].transcript;
        else interimText += r[0]?.transcript ?? "";
      }
      if (interimText) setInterim(interimText);
      if (finalText.trim()) {
        setInterim("");
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
        recognitionRef.current = null;
        setListening(false);
        send(finalText.trim(), true);
      }
    };
    rec.onerror = (e) => {
      recognitionRef.current = null;
      setListening(false);
      setInterim("");
      if (e.error === "aborted") return; // our Stop — stay silent
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        liveRef.current = false;
        setLive(false);
        pushMsg("genie", t("genieMicDenied"), langRef.current);
        return;
      }
      if (e.error === "no-speech") {
        if (forLive && liveRef.current) {
          // In live mode, a quiet moment just re-listens.
          startListening(true);
        } else {
          pushMsg("genie", t("genieVoiceNoSpeech"), langRef.current);
        }
        return;
      }
      // Other errors (network, audio-capture): fall back to typing.
      if (forLive) liveRef.current = false;
      setLive(false);
      pushMsg("genie", t("genieVoiceUnsupported"), langRef.current);
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setInterim("");
    };
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      pushMsg("genie", t("genieVoiceUnsupported"), langRef.current);
    }
  }

  function onMicTap() {
    if (listening) {
      // Tapping the mic while listening stops just the listening pass.
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.abort();
        } catch {
          /* ignore */
        }
      }
      setListening(false);
      setInterim("");
      return;
    }
    if (!voiceSupported) {
      pushMsg("genie", t("genieVoiceUnsupported"), langRef.current);
      return;
    }
    startListening(false);
  }

  function onTalkLiveTap() {
    if (live) {
      stopAll();
      return;
    }
    if (!voiceSupported) {
      pushMsg("genie", t("genieVoiceUnsupported"), langRef.current);
      return;
    }
    liveRef.current = true;
    setLive(true);
    startListening(true);
  }

  function openPanel() {
    setOpen(true);
    setMinimized(false);
    if (!messages.length) pushMsg("genie", t("genieGreeting"), langRef.current);
    setTimeout(() => inputRef.current?.focus(), 100);
  }

  function closePanel() {
    stopAll();
    setOpen(false);
  }

  const voiceActive = live || listening || speaking;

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
              {live && <span className="badge bg-danger ms-2">{t("genieTalkLive")}</span>}
            </span>
            <span className="d-flex align-items-center gap-1">
              <button
                type="button"
                className={`btn btn-sm ${voiceReplies ? "btn-success" : "btn-outline-secondary"}`}
                onClick={() => {
                  const next = !voiceReplies;
                  voiceRepliesRef.current = next;
                  setVoiceReplies(next);
                }}
                aria-pressed={voiceReplies}
                title={t("genieVoiceReplies")}
                data-testid="genie-voice-toggle"
              >
                🔊
              </button>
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
              {voiceActive && (
                <button
                  type="button"
                  className="btn btn-danger w-100 genie-stop"
                  onClick={stopAll}
                  data-testid="genie-stop"
                >
                  ■ {t("genieStop")}
                </button>
              )}

              <div className="genie-messages" data-testid="genie-messages">
                {messages.map((m) => (
                  <div key={m.id} className={`genie-msg ${m.role === "user" ? "genie-msg-user" : "genie-msg-genie"}`}>
                    <div className="genie-msg-text">{m.text}</div>
                    {m.role === "genie" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-link genie-hear p-0"
                        onClick={() => speak(m.text, m.lang)}
                        aria-label={t("genieHearReply")}
                        data-testid="genie-hear"
                      >
                        🔊 {t("genieHearReply")}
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

              <div className="genie-chips">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="btn btn-sm btn-outline-success genie-chip"
                    onClick={() => send(s.q[lang])}
                    data-testid="genie-chip"
                  >
                    {s.label[lang]}
                  </button>
                ))}
              </div>

              <div className="genie-controls d-flex gap-1">
                <button
                  type="button"
                  className={`btn btn-sm ${live ? "btn-danger" : "btn-outline-primary"} flex-shrink-0`}
                  onClick={onTalkLiveTap}
                  data-testid="genie-talk-live"
                >
                  🎙️ {t("genieTalkLive")}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary flex-shrink-0"
                  onClick={() => {
                    try {
                      localStorage.removeItem(STORAGE_KEY);
                    } catch {
                      /* ignore */
                    }
                    setMessages([]);
                    pushMsg("genie", t("genieGreeting"), langRef.current);
                  }}
                  data-testid="genie-clear"
                >
                  {t("genieClear")}
                </button>
              </div>

              {listening && (
                <div className="genie-listening" data-testid="genie-listening">
                  <span className="genie-mic-pulse" aria-hidden="true">
                    🎙️
                  </span>{" "}
                  {t("genieListening")}
                  {interim ? <span className="fst-italic"> “{interim}”</span> : ""}
                </div>
              )}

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
                <button
                  type="button"
                  className={`btn btn-sm ${listening ? "btn-danger genie-mic-live" : "btn-outline-secondary"}`}
                  onClick={onMicTap}
                  aria-label={t("genieListening")}
                  aria-pressed={listening}
                  data-testid="genie-mic"
                >
                  🎙️
                </button>
                <button type="submit" className="btn btn-sm btn-success" disabled={!input.trim() || thinking} data-testid="genie-send">
                  ➤
                </button>
              </form>
              {!voiceSupported && (
                <div className="small text-secondary mt-1" data-testid="genie-voice-note">
                  {t("genieVoiceUnsupported")}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
