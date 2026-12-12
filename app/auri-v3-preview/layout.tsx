// Diagnostic preview (direct URL only): never prerender it. It reads
// query params client-side and lazy-loads THREE/WebGL, so static
// generation only burns build memory for a page no user navigates to
// (QA B1, Dec 12, 2026 — build OOM in static generation).
export const dynamic = "force-dynamic";

export default function AuriV3PreviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
