import type { FieldKey } from "./types";
import { FIELDS } from "./fields";
import { saveDay, skipDay, clearAll } from "./db";
import { addDays, isoDate, startOfDay } from "./dates";

// Insert a few weeks of plausible fake data so the dashboard can be verified.
// ~8% of days are skipped, ~7% are left as gaps (never logged).
export async function seed(weeks = 6): Promise<number> {
  const days = weeks * 7;
  const today = startOfDay(new Date());
  let written = 0;

  for (let i = days; i >= 1; i--) {
    const date = isoDate(addDays(today, -i));
    const roll = Math.random();
    if (roll < 0.07) continue; // gap: no row at all
    if (roll < 0.15) {
      await skipDay(date);
      written++;
      continue;
    }

    const values = {} as Record<FieldKey, number>;
    for (const f of FIELDS) {
      switch (f.type) {
        case "number":
          values[f.key] = Math.round(Math.random() * 5 * 4) / 4; // 0–5h, .25 steps
          break;
        case "sleep":
          values[f.key] = Math.round((5.5 + Math.random() * 3.5) * 4) / 4; // 5.5–9h
          break;
        case "int":
          values[f.key] = Math.floor(Math.random() * 16); // 0–15
          break;
        default:
          // booleans: biased toward "yes"
          values[f.key] = Math.random() < 0.68 ? 1 : 0;
      }
    }
    await saveDay(date, values);
    written++;
  }
  return written;
}

export { clearAll };
