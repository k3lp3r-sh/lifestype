// One row of the daily_log table. Each habit is a nullable column added at
// runtime (see custom_habits in db.ts), hence the index signature.
export interface DailyLog {
  date: string; // YYYY-MM-DD, the day being scored
  logged_at: string; // ISO timestamp
  skipped: number; // 0 | 1

  // User-added habit columns.
  [key: string]: number | string | null;
}

// A habit's daily_log column, generated when the habit is created.
export type FieldKey = string;
