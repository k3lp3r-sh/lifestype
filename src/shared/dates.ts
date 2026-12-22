// All date logic works in the machine's LOCAL time (spec: "05:45 local time").

export const LOCK_HOUR = 5;
export const LOCK_MINUTE = 45;

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

export function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

// The widget always scores "yesterday" — the most recently completed calendar
// day. The 05:45 lock only governs *when* the widget proactively appears; the
// day being scored is yesterday whether you fill it right at 05:45, later that
// evening, or in the small hours after midnight (before the next 05:45).
export function pendingScoredDate(now: Date = new Date()): string {
  return isoDate(addDays(startOfDay(now), -1));
}

// Milliseconds until the next 05:45 fire from "now".
export function msUntilNextFire(now: Date = new Date()): number {
  const fire = startOfDay(now);
  fire.setHours(LOCK_HOUR, LOCK_MINUTE, 0, 0);
  if (fire.getTime() <= now.getTime()) {
    fire.setDate(fire.getDate() + 1);
  }
  return fire.getTime() - now.getTime();
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseIso(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function prettyDate(iso: string): string {
  const d = parseIso(iso);
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function weekdayName(iso: string): string {
  return WEEKDAYS[parseIso(iso).getDay()];
}

export const WEEKDAY_ORDER = WEEKDAYS;
