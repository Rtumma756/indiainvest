// NumberTicker — Magic UI pattern (MIT), re-implemented on
// requestAnimationFrame instead of the Motion package: the pilot's
// charts are hand-rolled SVG, so the Motion runtime (~tens of kB)
// would buy nothing here. Count-up <= 1s, once per value change,
// then sits still. Reduced motion -> the final value instantly.
// Values are formatted by the caller (lib/format.ts in IndiaInvest),
// so no number is ever hard-coded here.
"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./use-reduced-motion";

export function NumberTicker({
  value,
  format,
  duration = 800,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (reduced || from === value) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / Math.min(duration, 1000));
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (value - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduced]);

  const text = format ? format(display) : String(Math.round(display));
  return <span className={className}>{text}</span>;
}
