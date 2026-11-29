/** INR formatting: ₹ with Indian digit grouping, lakh / crore for big figures. */

export function inr(n: number, decimals = 2): string {
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function inr0(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

export function inrCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `₹${(n / 1e3).toFixed(1)}k`;
  return inr(n);
}

/** Market cap in ₹ crore, compact. */
export function mcapCr(n: number): string {
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} lakh Cr`;
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(1)}k Cr`;
  return `₹${Math.round(n)} Cr`;
}

export function pct(n: number, decimals = 2): string {
  return `${n >= 0 ? "+" : ""}${n.toFixed(decimals)}%`;
}

export function num(n: number, decimals = 2): string {
  return n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
