import type { Metadata } from "next";
import "bootstrap/dist/css/bootstrap.min.css";
import "./design-system.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "IndiaInvest — Indian Stock Analysis & Flags (Paper Trading)",
  description:
    "Free Indian stock-analysis tool for NSE and BSE stocks. Top 200 ranking, supply & demand, sector linkage, backtesting, paper trading in ₹. A facilitator tool — signals only, never advice, paper-only. English, తెలుగు, ગુજરાતી.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('indiainvest-theme')||'auto';var d=t==='auto'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.documentElement.setAttribute('data-bs-theme',d);}catch(e){}try{var m=localStorage.getItem('indiainvest-reduce-motion');var r=m==='on'||(m!=='off'&&(window.matchMedia('(prefers-reduced-motion: reduce)').matches||(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=4||(navigator.connection&&navigator.connection.saveData)));document.documentElement.setAttribute('data-reduce-motion',r?'true':'false');}catch(e){}})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
