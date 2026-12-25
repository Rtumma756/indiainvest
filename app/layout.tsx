import type { Metadata } from "next";
import { headers } from "next/headers";
import "bootstrap/dist/css/bootstrap.min.css";
import "./design-system.css";
import "./globals.css";
import StaleTabBanner from "../components/StaleTabBanner";

export const metadata: Metadata = {
  title: "IndiaInvest — Indian Stock Analysis & Flags (Paper Trading)",
  description:
    "Free Indian stock-analysis tool for NSE and BSE stocks. Top 200 ranking, supply & demand, sector linkage, backtesting, paper trading in ₹. A facilitator tool — signals only, never advice, paper-only. English, తెలుగు, ગુજરાતી.",
  icons: { icon: "/favicon.svg" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* CSP nonce round (Dec 25, 2026): per-request nonce minted in
     proxy.ts. Reading headers() opts the shell into dynamic
     rendering so Next stamps the nonce on its inline scripts; the
     theme script below carries it explicitly. */
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('indiainvest-theme')||'auto';var d=t==='auto'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.documentElement.setAttribute('data-bs-theme',d);}catch(e){}try{var m=localStorage.getItem('indiainvest-reduce-motion');var r=m==='on'||(m!=='off'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);document.documentElement.setAttribute('data-reduce-motion',r?'true':'false');}catch(e){}})();`,
          }}
        />
      </head>
      <body>{children}<StaleTabBanner /></body>
    </html>
  );
}
