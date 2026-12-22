import type { FieldKey } from "./types";
import { FIELD_BY_KEY, fieldsForDate } from "./fields";

// Shared scorecard form state + validation, used by the capture widget and the
// dashboard's past-entry editor. A boolean is 0 | 1 | unset; a number is a
// (possibly empty) string being edited.
export type Bools = Partial<Record<FieldKey, 0 | 1>>;
export type Nums = Partial<Record<FieldKey, string>>;

// Only habits that are visible AND already started on `date` are tracked, so
// completion and persistence key off that set.
export function boolKeys(date: string): FieldKey[] {
  return fieldsForDate(date).filter((f) => f.type === "bool").map((f) => f.key);
}
export function numKeys(date: string): FieldKey[] {
  return fieldsForDate(date).filter((f) => f.type !== "bool").map((f) => f.key);
}

export function numValid(raw: string | undefined): boolean {
  if (raw == null || raw.trim() === "") return false;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0;
}

export function formComplete(bools: Bools, nums: Nums, date: string): boolean {
  if (fieldsForDate(date).length === 0) return false; // no habits yet: nothing to score
  return boolKeys(date).every((k) => bools[k] != null) && numKeys(date).every((k) => numValid(nums[k]));
}

// Values for the tracked fields only; untracked columns are left out so
// saveDay preserves whatever they already held.
export function buildValues(bools: Bools, nums: Nums, date: string): Partial<Record<FieldKey, number>> {
  const out: Partial<Record<FieldKey, number>> = {};
  for (const k of boolKeys(date)) out[k] = bools[k]!;
  for (const k of numKeys(date)) {
    const n = Number(nums[k]);
    out[k] = FIELD_BY_KEY[k].type === "int" ? Math.round(n) : n;
  }
  return out;
}
