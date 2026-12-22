import Database from "@tauri-apps/plugin-sql";
import type { DailyLog, FieldKey } from "./types";
import { FIELDS, setFieldConfigState, type CustomHabit, type FieldType } from "./fields";
import { isoDate, startOfDay } from "./dates";
import { setTargetsState } from "./targets";

const DB_URL = "sqlite:lifestype.db";

let _db: Database | null = null;

export async function getDb(): Promise<Database> {
  if (_db) return _db;
  const db = await Database.load(DB_URL);
  // WAL mode: better concurrency between the widget and dashboard windows.
  await db.execute("PRAGMA journal_mode=WAL;");
  // One row per scored day. Habits are added to it as columns (addCustomHabit).
  // A day is complete when skipped = 1 or every habit that applied is non-null.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS daily_log (
       date TEXT PRIMARY KEY,
       logged_at TEXT NOT NULL,
       skipped INTEGER NOT NULL DEFAULT 0
     )`,
  );
  // Per-habit UI config (custom name, hidden, and the date it last became
  // tracked).
  await db.execute(
    `CREATE TABLE IF NOT EXISTS field_config (
       key TEXT PRIMARY KEY,
       name TEXT,
       hidden INTEGER NOT NULL DEFAULT 0,
       since TEXT
     )`,
  );
  // `since` was added after the table shipped; ignore the error when it exists.
  try {
    await db.execute("ALTER TABLE field_config ADD COLUMN since TEXT");
  } catch {
    /* column already present */
  }
  // Habits the user added from the UI. Each has a matching daily_log column.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS custom_habits (
       key TEXT PRIMARY KEY,
       label TEXT NOT NULL,
       type TEXT NOT NULL,
       grp TEXT NOT NULL,
       since TEXT NOT NULL,
       goal REAL
     )`,
  );
  // `goal` was added after the table shipped; ignore the error when it exists.
  try {
    await db.execute("ALTER TABLE custom_habits ADD COLUMN goal REAL");
  } catch {
    /* column already present */
  }
  // Per-habit weekly targets (days per week; 7 = daily). See targets.ts.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS habit_targets (
       key TEXT PRIMARY KEY,
       per_week INTEGER NOT NULL
     )`,
  );
  _db = db;
  return db;
}

interface FieldConfigRow {
  key: FieldKey;
  name: string | null;
  hidden: number;
  since: string | null;
}
interface CustomHabitRow {
  key: string;
  label: string;
  type: FieldType;
  grp: string;
  since: string;
  goal: number | null;
}

// Load field config + user-added habits into the in-memory catalog (fields.ts).
// Call before rendering any tracker so names/visibility/extra habits are current.
export async function initFieldConfig(): Promise<void> {
  const db = await getDb();
  const cfg = await db.select<FieldConfigRow[]>("SELECT key, name, hidden, since FROM field_config");
  const customs = await db.select<CustomHabitRow[]>(
    "SELECT key, label, type, grp, since, goal FROM custom_habits ORDER BY rowid ASC",
  );
  const hidden = new Set<FieldKey>();
  const names: Partial<Record<FieldKey, string>> = {};
  const since: Partial<Record<FieldKey, string>> = {};
  for (const r of cfg) {
    if (r.hidden) hidden.add(r.key);
    if (r.name && r.name.trim() !== "") names[r.key] = r.name;
    if (r.since) since[r.key] = r.since;
  }
  const habits: CustomHabit[] = customs.map((c) => ({
    key: c.key,
    label: c.label,
    type: c.type,
    group: c.grp,
    since: c.since,
    goal: c.goal,
  }));
  setFieldConfigState(hidden, names, habits, since);

  const targets = await db.select<{ key: string; per_week: number }[]>("SELECT key, per_week FROM habit_targets");
  setTargetsState(Object.fromEntries(targets.map((t) => [t.key, t.per_week])));
}

export async function saveTarget(key: FieldKey, perWeek: number): Promise<void> {
  const db = await getDb();
  await db.execute("INSERT OR REPLACE INTO habit_targets (key, per_week) VALUES ($1, $2)", [key, perWeek]);
}

// Persist config for one field. `name` null clears the custom name (default).
// Switching a habit back on stamps today as its start date, so days recorded
// while it was hidden are not retroactively turned incomplete.
export async function saveFieldConfig(key: FieldKey, name: string | null, hidden: boolean): Promise<void> {
  const db = await getDb();
  const prev = await db.select<FieldConfigRow[]>(
    "SELECT key, name, hidden, since FROM field_config WHERE key = $1",
    [key],
  );
  const wasHidden = prev[0]?.hidden === 1;
  const since = !hidden && wasHidden ? isoDate(startOfDay(new Date())) : (prev[0]?.since ?? null);
  await db.execute(
    "INSERT OR REPLACE INTO field_config (key, name, hidden, since) VALUES ($1, $2, $3, $4)",
    [key, name && name.trim() !== "" ? name.trim() : null, hidden ? 1 : 0, since],
  );
}

// Column-safe identifier derived from the habit's name.
function slugify(label: string): string {
  const s = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  return s || "habit";
}

// Add a habit: creates a real daily_log column plus its catalog row. Tracking
// starts today, so previously completed days stay complete.
export async function addCustomHabit(
  label: string,
  type: FieldType,
  group: string,
  goal: number | null,
): Promise<string> {
  const db = await getDb();
  const existing = await db.select<{ key: string }[]>("SELECT key FROM custom_habits");
  const taken = new Set(existing.map((r) => r.key));

  const base = "c_" + slugify(label);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;

  const colType = type === "number" || type === "sleep" ? "REAL" : "INTEGER";
  // Identifier is slug-sanitised ([a-z0-9_]) so it is safe to interpolate.
  await db.execute(`ALTER TABLE daily_log ADD COLUMN "${key}" ${colType}`);
  await db.execute(
    "INSERT INTO custom_habits (key, label, type, grp, since, goal) VALUES ($1, $2, $3, $4, $5, $6)",
    [key, label.trim(), type, group, isoDate(startOfDay(new Date())), goal],
  );
  return key;
}

export async function getDay(date: string): Promise<DailyLog | null> {
  const db = await getDb();
  const rows = await db.select<DailyLog[]>(
    "SELECT * FROM daily_log WHERE date = $1",
    [date],
  );
  return rows[0] ?? null;
}

export async function getAllDays(): Promise<DailyLog[]> {
  const db = await getDb();
  return db.select<DailyLog[]>("SELECT * FROM daily_log ORDER BY date ASC");
}

// Persist a scorecard for a day. Only the supplied columns are written, so
// values for hidden or not-yet-started habits are preserved, not blanked.
export async function saveDay(
  date: string,
  values: Partial<Record<FieldKey, number>>,
): Promise<void> {
  const db = await getDb();
  const keys = Object.keys(values).filter((k) => values[k] != null);
  const cols = ["date", "logged_at", "skipped", ...keys];
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const params: unknown[] = [date, new Date().toISOString(), 0, ...keys.map((k) => values[k])];
  const updates = ["logged_at", "skipped", ...keys]
    .map((c) => `"${c}" = excluded."${c}"`)
    .join(", ");
  await db.execute(
    `INSERT INTO daily_log (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${placeholders})
     ON CONFLICT(date) DO UPDATE SET ${updates}`,
    params,
  );
}

// Set (or clear, with null) one field on a day without touching the others.
// Used by the panel's live check-offs; the 05:45 widget then confirms the day.
export async function setDayValue(date: string, key: FieldKey, value: number | null): Promise<void> {
  if (!/^[a-z0-9_]+$/.test(key)) throw new Error(`bad field key ${key}`);
  const db = await getDb();
  await db.execute(
    `INSERT INTO daily_log (date, logged_at, skipped, "${key}") VALUES ($1, $2, 0, $3)
     ON CONFLICT(date) DO UPDATE SET "${key}" = excluded."${key}"`,
    [date, new Date().toISOString(), value],
  );
}

// Fold the WAL into the main file so a file-level backup is complete.
export async function checkpoint(): Promise<void> {
  const db = await getDb();
  await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
}

// Mark a day skipped: excluded from streaks/averages (a gap, not a zero).
export async function skipDay(date: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO daily_log (date, logged_at, skipped) VALUES ($1, $2, 1)
     ON CONFLICT(date) DO UPDATE SET logged_at = excluded.logged_at, skipped = 1`,
    [date, new Date().toISOString()],
  );
}

// Remove a day entirely (back to "no entry").
export async function deleteDay(date: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM daily_log WHERE date = $1", [date]);
}

export async function clearAll(): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM daily_log");
}

// Re-exported so callers can enumerate the live catalog without a second import.
export { FIELDS };
