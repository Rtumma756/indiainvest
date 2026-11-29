/**
 * NSE equity trading holidays 2026 (weekday closures), per NSE circulars
 * NSE/CMTR/71775 and NSE/FAOP/71777 (Dec 12, 2025). Equity segment only.
 * 15 weekday holidays; weekend festivals and the Feb 1, 2026 special
 * Budget session are listed separately. Re-check nseindia.com — NSE can
 * add a holiday by circular (e.g. the Jan 15, 2026 Maharashtra municipal
 * election closure was added that way).
 */
export interface NseHoliday { date: string; day: string; name: string }

export const NSE_HOLIDAYS_2026: NseHoliday[] = [
  { date: "2026-01-15", day: "Thursday", name: "Municipal Corporation Election (Maharashtra) — special closure" },
  { date: "2026-01-26", day: "Monday", name: "Republic Day" },
  { date: "2026-03-03", day: "Tuesday", name: "Holi" },
  { date: "2026-03-26", day: "Thursday", name: "Shri Ram Navami" },
  { date: "2026-03-31", day: "Tuesday", name: "Shri Mahavir Jayanti" },
  { date: "2026-04-03", day: "Friday", name: "Good Friday" },
  { date: "2026-04-14", day: "Tuesday", name: "Dr. Baba Saheb Ambedkar Jayanti" },
  { date: "2026-05-01", day: "Friday", name: "Maharashtra Day" },
  { date: "2026-05-28", day: "Thursday", name: "Bakri Id" },
  { date: "2026-06-26", day: "Friday", name: "Muharram" },
  { date: "2026-09-14", day: "Monday", name: "Ganesh Chaturthi" },
  { date: "2026-10-02", day: "Friday", name: "Mahatma Gandhi Jayanti" },
  { date: "2026-10-20", day: "Tuesday", name: "Dussehra" },
  { date: "2026-11-10", day: "Tuesday", name: "Diwali — Balipratipada" },
  { date: "2026-11-24", day: "Tuesday", name: "Prakash Gurpurb Sri Guru Nanak Dev" },
  { date: "2026-12-25", day: "Friday", name: "Christmas" },
];

export const NSE_WEEKEND_FESTIVALS_2026: NseHoliday[] = [
  { date: "2026-02-15", day: "Sunday", name: "Mahashivratri" },
  { date: "2026-03-21", day: "Saturday", name: "Id-Ul-Fitr (Ramadan Eid)" },
  { date: "2026-08-15", day: "Saturday", name: "Independence Day" },
  { date: "2026-11-08", day: "Sunday", name: "Diwali Laxmi Pujan — Muhurat Trading session" },
];

export const MARKET_HOURS = "Mon–Fri, 9:15 a.m. – 3:30 p.m. IST (pre-open 9:00–9:15 a.m.)";

/** Is the NSE equity market open right now (IST)? Weekends + holidays closed. */
export function marketStatus(now = new Date()): { open: boolean; label: string; nextHoliday?: NseHoliday } {
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const ymd = ist.toISOString().slice(0, 10);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const holiday = NSE_HOLIDAYS_2026.find((h) => h.date === ymd);
  const upcoming = NSE_HOLIDAYS_2026.find((h) => h.date >= ymd);
  if (holiday) return { open: false, label: `Closed today — ${holiday.name}`, nextHoliday: upcoming };
  if (day === 0 || day === 6) return { open: false, label: "Closed — weekend", nextHoliday: upcoming };
  if (mins >= 555 && mins < 930) return { open: true, label: "Open now — regular session", nextHoliday: upcoming };
  if (mins >= 540 && mins < 555) return { open: false, label: "Pre-open session (9:00–9:15 a.m.)", nextHoliday: upcoming };
  return { open: false, label: "Closed — outside 9:15 a.m.–3:30 p.m. IST", nextHoliday: upcoming };
}
