import type { DailyLog, FieldKey } from "./types";

// "sleep" is hours too, but recorded without a target; it feeds the Sleep views.
export type FieldType = "bool" | "number" | "int" | "sleep";
export type StreakRule = "bool" | "threshold" | "positive" | "tracked";

export interface FieldDef {
  key: FieldKey;
  label: string;
  short: string; // compact label for the widget / tables
  type: FieldType;
  group: string;
  rule: StreakRule;
  step?: number; // for number inputs
  goal?: number; // counts toward its streak at >= this ("threshold" rule)
}

// A habit the user added from the UI. The app ships with none. Backed by a real daily_log column.
// `since` is the first date it applies to, so adding a habit never retroactively
// turns previously-complete days into incomplete ones.
export interface CustomHabit {
  key: FieldKey;
  label: string;
  type: FieldType;
  group: string;
  since: string; // YYYY-MM-DD
  goal: number | null; // minimum that counts; null = anything above zero
}

// The live catalog of the user's habits, empty until some are added. Rebuilt in
// place by setFieldConfigState so existing imports stay valid.
export const FIELDS: FieldDef[] = [];
export const FIELD_GROUPS: string[] = [];
export const FIELD_BY_KEY: Record<FieldKey, FieldDef> = {};

// Turn a user-added habit into a field definition. Numeric habits count toward
// their streak at their goal, or on any value above zero without one; yes/no
// habits count on "Yes"; sleep counts on any recorded value.
function defFor(c: CustomHabit): FieldDef {
  return {
    key: c.key,
    label: c.label,
    short: c.label,
    type: c.type,
    group: c.group,
    rule: c.type === "bool" ? "bool" : c.type === "sleep" ? "tracked" : c.goal != null ? "threshold" : "positive",
    step: c.type === "int" ? 1 : 0.25,
    goal: c.goal ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// User field config (loaded from field_config + custom_habits at startup).
// Each habit is a daily_log column. Habits can be renamed and hidden but never
// deleted, so historical data is never destroyed.
// ---------------------------------------------------------------------------
let _hidden: Set<FieldKey> = new Set();
let _names: Partial<Record<FieldKey, string>> = {};
let _since: Map<FieldKey, string> = new Map();

export function setFieldConfigState(
  hidden: Set<FieldKey>,
  names: Partial<Record<FieldKey, string>>,
  customs: CustomHabit[] = [],
  since: Partial<Record<FieldKey, string>> = {},
): void {
  _hidden = hidden;
  _names = names;

  // A habit applies from the later of: the day it was added, and the day it was
  // last switched back on. Days recorded while it was hidden stay complete.
  _since = new Map(customs.map((c) => [c.key, c.since]));
  for (const [key, day] of Object.entries(since)) {
    if (!day) continue;
    const prev = _since.get(key);
    _since.set(key, prev != null && prev > day ? prev : day);
  }

  // Rebuild the catalog in place (identity is kept so importers stay correct).
  FIELDS.length = 0;
  FIELDS.push(...customs.map(defFor));

  FIELD_GROUPS.length = 0;
  for (const c of customs) if (!FIELD_GROUPS.includes(c.group)) FIELD_GROUPS.push(c.group);

  for (const k of Object.keys(FIELD_BY_KEY)) delete FIELD_BY_KEY[k];
  for (const f of FIELDS) FIELD_BY_KEY[f.key] = f;
}

export function isFieldHidden(key: FieldKey): boolean {
  return _hidden.has(key);
}

// Display name for a field: the user's custom name if set, else the short label.
export function fname(key: FieldKey): string {
  return _names[key] ?? FIELD_BY_KEY[key]?.short ?? key;
}

// Raw stored custom name (null when using the default), for the config editor.
export function customName(key: FieldKey): string | null {
  return _names[key] ?? null;
}

// The first date a habit applies to (added-on date, or last switched-on date).
export function fieldSince(key: FieldKey): string | null {
  return _since.get(key) ?? null;
}

export function visibleFields(): FieldDef[] {
  return FIELDS.filter((f) => !_hidden.has(f.key));
}

// The sleep habit, if there is one (Sleep tab, panel tile and chart).
export function sleepField(): FieldDef | undefined {
  return FIELDS.find((f) => f.type === "sleep");
}

export function visibleGroups(): string[] {
  const vis = visibleFields();
  return FIELD_GROUPS.filter((g) => vis.some((f) => f.group === g));
}

// Fields to actually ask about for a given date: visible, and already started.
export function fieldsForDate(date: string): FieldDef[] {
  return visibleFields().filter((f) => {
    const s = _since.get(f.key);
    return s == null || date >= s;
  });
}

// Does this field "count" toward its streak on a given complete day?
export function fieldCounts(row: DailyLog, key: FieldKey): boolean {
  const def = FIELD_BY_KEY[key];
  if (!def) return false;
  const v = row[key];
  switch (def.rule) {
    case "bool":
      return v === 1;
    case "threshold":
      return v != null && (v as number) >= (def.goal ?? 0);
    case "positive":
      return v != null && (v as number) > 0;
    case "tracked":
      return v != null; // any recorded value
  }
}

// A day is complete when it is skipped, or every field that applied on that day
// is non-null. Hidden habits are not tracked, and a habit added later is not
// required for days before it existed.
export function isComplete(row: DailyLog): boolean {
  if (row.skipped === 1) return true;
  return fieldsForDate(row.date).every((f) => row[f.key] != null);
}
