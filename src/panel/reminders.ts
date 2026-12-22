import type { DailyLog } from "../shared/types";
import { fname } from "../shared/fields";
import { todayIso, weekStart } from "../shared/targets";
import { computeFocus, weekReview } from "./insights";
import { notifyOncePerDay } from "./notify";

// Timed nudges, checked every minute by the always-on panel. Each fires once a
// day inside its window (so a late start still catches up, but not hours late).
interface Slot {
  id: string;
  from: number; // minutes after midnight
  to: number;
  sundayOnly?: boolean;
}
export const SLOTS: Slot[] = [
  { id: "midday", from: 13 * 60, to: 16 * 60 },
  { id: "evening", from: 21 * 60, to: 23 * 60 + 59 },
  { id: "weekly", from: 20 * 60, to: 23 * 60 + 59, sundayOnly: true },
];

const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);

export async function checkReminders(rows: DailyLog[], now = new Date()): Promise<void> {
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = todayIso();
  for (const slot of SLOTS) {
    if (mins < slot.from || mins > slot.to || (slot.sundayOnly && now.getDay() !== 0)) continue;
    const msg = message(slot.id, rows);
    if (msg) await notifyOncePerDay(slot.id, today, msg.title, msg.body);
  }
}

function message(id: string, rows: DailyLog[]): { title: string; body: string } | null {
  const focus = computeFocus(rows);
  if (id === "midday") {
    if (!focus.length) return null;
    return {
      title: `Today's focus: ${focus.slice(0, 3).map((f) => fname(f.key)).join(", ")}`,
      body: focus.slice(0, 3).map((f) => `${fname(f.key)} — ${f.reason}`).join("\n"),
    };
  }
  if (id === "evening") {
    const risky = focus.filter((f) => f.urgency >= 2.5);
    if (!risky.length) return null;
    return {
      title: `${risky.length} streak${risky.length > 1 ? "s" : ""} at risk tonight`,
      body: risky.map((f) => `${fname(f.key)} — ${f.reason}`).join("\n"),
    };
  }
  if (id === "weekly") {
    const r = weekReview(rows, weekStart(todayIso()));
    const ranked = r.perHabit.filter((h) => h.att != null).sort((a, b) => (b.att as number) - (a.att as number));
    const delta = r.score != null && r.prevScore != null ? Math.round((r.score - r.prevScore) * 100) : null;
    return {
      title: `Week review: ${pct(r.score)} on target${delta == null ? "" : ` (${delta >= 0 ? "▲" : "▼"}${Math.abs(delta)} pts)`}`,
      body: [
        ranked.length && `Best: ${ranked.slice(0, 2).map((h) => `${fname(h.key)} ${h.hits}/${h.need}`).join(", ")}`,
        ranked.length > 2 && `Needs work: ${ranked.slice(-2).map((h) => `${fname(h.key)} ${h.hits}/${h.need}`).join(", ")}`,
      ].filter(Boolean).join("\n"),
    };
  }
  return null;
}
