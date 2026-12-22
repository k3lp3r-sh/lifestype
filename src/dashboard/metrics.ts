import type { DailyLog, FieldKey } from "../shared/types";
import { FIELD_BY_KEY, isComplete } from "../shared/fields";
import { addDays, isoDate, startOfDay } from "../shared/dates";

export type RangeKey = "week" | "month" | "all";

export const RANGE_DAYS: Record<RangeKey, number | null> = {
  week: 7,
  month: 30,
  all: null,
};

// Rows the dashboard should show for a range: non-skipped rows within the
// cutoff (skipped days are excluded from averages/trends — treated as gaps).
export function scoredRows(rows: DailyLog[], range: RangeKey): DailyLog[] {
  const cutoff = rangeCutoff(range);
  return rows.filter((r) => r.skipped !== 1 && isComplete(r) && (!cutoff || r.date >= cutoff));
}

export function rangeCutoff(range: RangeKey): string | null {
  const n = RANGE_DAYS[range];
  if (n == null) return null;
  return isoDate(addDays(startOfDay(new Date()), -(n - 1)));
}

// Numeric view of a field on a row: booleans -> 0/1; numbers as-is; null if missing.
export function numericValue(row: DailyLog, key: FieldKey): number | null {
  const v = row[key];
  return v == null ? null : (v as number);
}

export function isBoolField(key: FieldKey): boolean {
  return FIELD_BY_KEY[key].type === "bool";
}

// Pearson correlation coefficient of paired samples.
export function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return NaN;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? NaN : num / den;
}

export function mean(vals: number[]): number | null {
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}
