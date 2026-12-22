import type { DailyLog, FieldKey } from "./types";
import { fieldCounts, isComplete } from "./fields";
import { addDays, isoDate, parseIso } from "./dates";

export interface StreakResult {
  current: number;
  longest: number;
}

// Streaks per field. Skipped days are gaps: they neither extend nor reset a
// streak (ignored). A missing day, or a complete day where the field does not
// count, breaks the streak.
export function computeStreak(rows: DailyLog[], key: FieldKey): StreakResult {
  if (rows.length === 0) return { current: 0, longest: 0 };

  const complete = new Map<string, DailyLog>();
  const skipped = new Set<string>();
  for (const r of rows) {
    if (r.skipped === 1) skipped.add(r.date);
    else if (isComplete(r)) complete.set(r.date, r);
  }

  // Span only settled days: an unfinished trailing day (today's live
  // check-offs, or yesterday before the 05:45 score) is not a miss yet.
  const dates = [...complete.keys(), ...skipped].sort();
  if (dates.length === 0) return { current: 0, longest: 0 };
  const start = parseIso(dates[0]);
  const end = parseIso(dates[dates.length - 1]);

  // Longest: forward sweep across the full calendar span.
  let longest = 0;
  let run = 0;
  for (let d = new Date(start); d.getTime() <= end.getTime(); d = addDays(d, 1)) {
    const ds = isoDate(d);
    if (skipped.has(ds)) continue; // gap
    const row = complete.get(ds);
    if (row && fieldCounts(row, key)) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  // Current: walk backward from the last known day until a non-count / gap.
  let current = 0;
  for (let d = new Date(end); d.getTime() >= start.getTime(); d = addDays(d, -1)) {
    const ds = isoDate(d);
    if (skipped.has(ds)) continue; // gap
    const row = complete.get(ds);
    if (row && fieldCounts(row, key)) current += 1;
    else break;
  }

  return { current, longest };
}
