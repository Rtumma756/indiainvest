// lib/auri-diag.ts — Preview-only diagnostic bus for the AURI hero.
//
// The user's phone shows the flat SVG after 80 s while his own device
// passes a raw WebGL diagnostic 8/8 (Dec 9, 2026): the fault is inside
// the app's R3F/React startup layer, and desktop probes cannot
// reproduce it. This bus carries one diagnostic line from the lazy
// AuriCharacter chunk (and from the dynamic-import loader in
// GenieFace) out to a visible readout in GenieFace, so a phone
// screenshot carries the cause: tier, ready, GLB, visibility,
// renderer-created, chunk, last error.
//
// Readout only: no app logic reads this. Never merged to production
// as-is — the readout is a Preview diagnostic, not production UI.

export type AuriDiagListener = (line: string) => void;

let line = "AURI chunk=loading tier=— ready=0 glb=n/a vis=1 renderer=0 err=—";
const listeners = new Set<AuriDiagListener>();

export function getAuriDiagLine(): string {
  return line;
}

/** Set the line (deduped) and notify subscribers. Call only from
 *  effects / event handlers / promise callbacks, never during render. */
export function setAuriDiagLine(next: string): void {
  if (next === line) return;
  line = next;
  listeners.forEach((fn) => fn(next));
}

export function subscribeAuriDiag(fn: AuriDiagListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
