import type { DailyLog, FieldKey } from "./types";
import { fieldCounts, fieldSince, isComplete, type FieldDef } from "./fields";
import { addDays, isoDate, parseIso, startOfDay } from "./dates";

// ---------------------------------------------------------------------------
// Per-habit targets: how many days a week a habit should count. 7 = daily
// (judged by day streaks); 1..6 = weekly (judged per Mon–Sun week, with week
// streaks); 0 = "just log it" (recorded and shown, never scored or alerted).
// Stored in habit_targets; daily until changed in Manage habits.
// ---------------------------------------------------------------------------
let _targets: Partial<Record<FieldKey, number>> = {};

export function setTargetsState(t: Partial<Record<FieldKey, number>>): void {
  _targets = t;
}

export function targetOf(key: FieldKey): number {
  return _targets[key] ?? 7;
}
export const isDaily = (key: FieldKey) => targetOf(key) >= 7;
export const isLogOnly = (key: FieldKey) => targetOf(key) === 0;
export const targetLabel = (key: FieldKey) =>
  isLogOnly(key) ? "log only" : isDaily(key) ? "daily" : `${targetOf(key)}×/wk`;

// Weeks run Monday–Sunday.
export function weekStart(iso: string): string {
  const d = parseIso(iso);
  return isoDate(addDays(d, -((d.getDay() + 6) % 7)));
}
export function todayIso(): string {
  return isoDate(startOfDay(new Date()));
}

const settledDay = (r: DailyLog) => r.skipped === 1 || isComplete(r);

// How a period went against the target: 1 = on target. Daily habits give their
// hit rate; weekly habits give hits / (target × days/7), capped at 1.
export function attainment(rows: DailyLog[], f: FieldDef): number | null {
  if (isLogOnly(f.key)) return null;
  const days = rows.filter((r) => r.skipped !== 1 && isComplete(r) && r[f.key] != null);
  if (!days.length) return null;
  const hits = days.filter((r) => fieldCounts(r, f.key)).length;
  const expected = (targetOf(f.key) / 7) * days.length;
  return Math.min(1, hits / expected);
}

export interface WeekTally {
  start: string; // Monday
  hits: number;
  need: number; // target, reduced for skipped days and days before the habit started
  open: number; // days not yet settled (future, today, unscored)
  done: boolean; // the week is over
}

// One week's tally for a habit. Today's live check-offs count as hits.
export function weekTally(rows: DailyLog[], key: FieldKey, start: string): WeekTally {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const today = todayIso();
  const yesterday = isoDate(addDays(parseIso(today), -1));
  const since = fieldSince(key);
  let hits = 0;
  let skipped = 0; // also counts days before the habit existed
  let open = 0;
  for (let i = 0; i < 7; i++) {
    const ds = isoDate(addDays(parseIso(start), i));
    const r = byDate.get(ds);
    if (r?.skipped === 1 || (since != null && ds < since && r?.[key] == null)) skipped++;
    else if (r && r[key] != null && fieldCounts(r, key)) hits++;
    // Still open: today/future, an unfinished row, or yesterday awaiting the 05:45 score.
    else if (ds >= today || (r ? !settledDay(r) : ds === yesterday)) open++;
  }
  const need = Math.ceil((targetOf(key) * (7 - skipped)) / 7);
  const end = isoDate(addDays(parseIso(start), 6));
  return { start, hits, need, open, done: end < today };
}

// Consecutive weeks on target. The running week counts once it's met and
// never breaks the streak while it's still in progress.
export function weekStreak(rows: DailyLog[], key: FieldKey): { current: number; longest: number; lastMissed: WeekTally | null } {
  const tracked = rows.filter((r) => r.skipped !== 1 && r[key] != null);
  if (!tracked.length) return { current: 0, longest: 0, lastMissed: null };
  const weeks: WeekTally[] = [];
  for (let w = weekStart(tracked[0].date); w <= weekStart(todayIso()); w = isoDate(addDays(parseIso(w), 7))) {
    weeks.push(weekTally(rows, key, w));
  }
  let run = 0;
  let longest = 0;
  let lastMissed: WeekTally | null = null;
  for (const t of weeks) {
    if (t.need === 0) continue; // habit not tracked that week: neutral
    if (t.hits >= t.need) run++;
    else if (t.done) {
      run = 0;
      lastMissed = t;
    }
    longest = Math.max(longest, run);
  }
  return { current: run, longest, lastMissed };
}

// Full weeks in a row (most recent first) that missed the target.
export function missedWeeksRunning(rows: DailyLog[], key: FieldKey): WeekTally[] {
  const out: WeekTally[] = [];
  let w = isoDate(addDays(parseIso(weekStart(todayIso())), -7));
  const first = rows.find((r) => r.skipped !== 1 && r[key] != null)?.date;
  if (!first) return out;
  while (w >= weekStart(first)) {
    const t = weekTally(rows, key, w);
    if (t.hits >= t.need) break;
    out.push(t);
    w = isoDate(addDays(parseIso(w), -7));
  }
  return out;
}

