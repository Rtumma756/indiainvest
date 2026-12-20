"use client";

/**
 * Stale-tab banner (Dec 20, 2026, standing iOS voice rule): an
 * already-open tab keeps running old JS after a deploy — the exact
 * failure that made phone voice fixes look unshipped. Poll
 * /version.json (no-store) on mount, on tab refocus and every
 * 5 minutes; when the served build differs from this tab's baked
 * BUILD_ID, show a plain refresh prompt. Never auto-reloads (that
 * could cut a Talk session or lose paper state mid-action).
 */
import { useEffect, useState } from "react";
import { BUILD_ID } from "../lib/build-version";
import { isStaleBuild, logVoiceDiag } from "../lib/genie-voice";
import { LANG_STORAGE_KEY, translate, type Lang } from "../lib/i18n";

const CHECK_MS = 5 * 60 * 1000;

export default function StaleTabBanner() {
  const [stale, setStale] = useState(false);
  const [lang, setLang] = useState<Lang>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === "te" || saved === "gu" || saved === "en") setLang(saved);
    } catch {
      /* keep English */
    }
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch(`/version.json?ts=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { build?: unknown };
        if (!cancelled && isStaleBuild(BUILD_ID, data.build)) {
          setStale(true);
          logVoiceDiag("stale-tab.detected", String(data.build));
        }
      } catch {
        /* offline — never nag on a failed check */
      }
    };
    void check();
    const id = setInterval(check, CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!stale) return null;
  return (
    <div
      role="alert"
      data-testid="stale-tab-banner"
      style={{
        position: "fixed",
        left: 12,
        right: 12,
        bottom: 12,
        zIndex: 2000,
        display: "flex",
        gap: 12,
        alignItems: "center",
        justifyContent: "space-between",
        padding: "12px 16px",
        borderRadius: 14,
        background: "#0f2e2b",
        color: "#fff",
        boxShadow: "0 8px 30px rgba(0,0,0,.35)",
        fontSize: 15,
      }}
    >
      <span>{translate(lang, "staleTabBanner")}</span>
      <button
        type="button"
        data-testid="stale-tab-refresh"
        onClick={() => window.location.reload()}
        style={{
          border: 0,
          borderRadius: 10,
          padding: "8px 16px",
          fontWeight: 700,
          background: "#2dd4bf",
          color: "#06231f",
          minHeight: 44,
        }}
      >
        {translate(lang, "staleTabRefresh")}
      </button>
    </div>
  );
}
