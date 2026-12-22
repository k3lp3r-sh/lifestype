import type { DailyLog } from "../shared/types";
import { FIELD_BY_KEY, fieldCounts, fieldsForDate, fname, isComplete, visibleFields, type FieldDef } from "../shared/fields";
import { computeStreak } from "../shared/streaks";
import { addDays, isoDate, parseIso, startOfDay, weekdayName, WEEKDAY_ORDER } from "../shared/dates";
import { mean } from "../dashboard/metrics";
import {
  attainment, isDaily, isLogOnly, missedWeeksRunning, targetLabel, todayIso, weekStart, weekStreak, weekTally,
} from "../shared/targets";

// Plain-language findings for the desktop panel. Everything is computed over
// days ending YESTERDAY (today is never scored until tomorrow morning).
// Skipped days are gaps, as everywhere else in the app.

export type Tone = "good" | "bad" | "info";
export interface Insight {
  tone: Tone;
  title: string;
  detail: string;
  score: number; // ranking weight; higher shows first
}

const SLEEP_GOOD_H = 7; // sleep split for "after a good night" comparisons
const PATTERN_DAYS = 90; // history used for weekday patterns and links
const MAX_INSIGHTS = 5;
export const STREAK_MIN = 3; // a "proper" streak: this many counted days in a row
export const NEGLECT_DAYS = 14; // alert when a habit hasn't had one for this long

// The window of n days ending yesterday, offset `back` windows into the past.
export function windowDates(n: number, back = 0): [string, string] {
  const end = addDays(startOfDay(new Date()), -1 - back * n);
  return [isoDate(addDays(end, -(n - 1))), isoDate(end)];
}

export function scoredIn(rows: DailyLog[], [from, to]: [string, string]): DailyLog[] {
  return rows.filter((r) => r.skipped !== 1 && isComplete(r) && r.date >= from && r.date <= to);
}

// Habits are fields with a hit/miss rule; sleep ("tracked") is a metric.
export function habitFields(): FieldDef[] {
  return visibleFields().filter((f) => f.rule !== "tracked");
}
// Habits with a target, i.e. the ones that get scored, streak-judged and alerted.
export function judgedFields(): FieldDef[] {
  return habitFields().filter((f) => !isLogOnly(f.key));
}
export function numericFields(): FieldDef[] {
  return visibleFields().filter((f) => f.type !== "bool");
}

export interface Rate {
  hits: number;
  n: number;
  rate: number | null;
}
export function hitRate(rows: DailyLog[], f: FieldDef): Rate {
  const applicable = rows.filter((r) => r[f.key] != null);
  const hits = applicable.filter((r) => fieldCounts(r, f.key)).length;
  return { hits, n: applicable.length, rate: applicable.length ? hits / applicable.length : null };
}

export function avgOf(rows: DailyLog[], f: FieldDef): number | null {
  return mean(rows.filter((r) => r[f.key] != null).map((r) => r[f.key] as number));
}

// Share of applicable DAILY habits hit on one day, 0..1. (Weekly-target habits
// can't be judged on one day; they count in periodScore.)
export function dayScore(r: DailyLog): number | null {
  const fs = habitFields().filter((f) => isDaily(f.key) && r[f.key] != null);
  if (!fs.length) return null;
  return fs.filter((f) => fieldCounts(r, f.key)).length / fs.length;
}

// How on-target a period was across all habits, 0..1 (mean attainment).
export function periodScore(rows: DailyLog[]): number | null {
  const vals = judgedFields().map((f) => attainment(rows, f)).filter((v): v is number => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

export function fmtNum(f: FieldDef, v: number): string {
  return f.type === "int" ? v.toFixed(1).replace(/\.0$/, "") : `${v.toFixed(1)}h`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function computeInsights(rows: DailyLog[]): Insight[] {
  const out: Insight[] = [];
  const thisWeek = scoredIn(rows, windowDates(7));
  const lastWeek = scoredIn(rows, windowDates(7, 1));
  const history = scoredIn(rows, windowDates(PATTERN_DAYS));

  // Yesterday not scored yet: everything below is missing a day.
  const yesterday = windowDates(1)[1];
  const yRow = rows.find((r) => r.date === yesterday);
  if (fieldsForDate(yesterday).length > 0 && (!yRow || !isComplete(yRow))) {
    out.push({ tone: "info", title: "Yesterday isn't scored yet", detail: "Fill the widget so today's read is complete.", score: 9 });
  }

  // 1. Week-over-week movement, per habit.
  for (const f of judgedFields()) {
    const a = hitRate(thisWeek, f);
    const b = hitRate(lastWeek, f);
    if (a.n < 4 || b.n < 4 || a.rate == null || b.rate == null) continue;
    const d = a.rate - b.rate;
    if (Math.abs(d) < 0.3) continue;
    out.push({
      tone: d > 0 ? "good" : "bad",
      title: d > 0 ? `${fname(f.key)} is up` : `${fname(f.key)} is slipping`,
      detail: `${a.hits} of ${a.n} days this week vs ${b.hits} of ${b.n} the week before.`,
      score: Math.abs(d),
    });
  }

  // 2. Week-over-week movement in averages (hours and counts).
  for (const f of numericFields()) {
    const a = avgOf(thisWeek, f);
    const b = avgOf(lastWeek, f);
    if (a == null || b == null) continue;
    const diff = a - b;
    const rel = b === 0 ? (a === 0 ? 0 : 1) : diff / b;
    const bigEnough = f.type === "int" ? Math.abs(diff) >= 1 : Math.abs(diff) >= 0.5;
    if (Math.abs(rel) < 0.2 || !bigEnough) continue;
    out.push({
      tone: isLogOnly(f.key) ? "info" : diff > 0 ? "good" : "bad",
      title: `${fname(f.key)} ${diff > 0 ? "up" : "down"} ${fmtNum(f, Math.abs(diff))} a day`,
      detail: `Averaging ${fmtNum(f, a)} this week, from ${fmtNum(f, b)} the week before.`,
      score: Math.min(1, Math.abs(rel)),
    });
  }

  // 3. Streaks: records and near-records (broken streaks are alerts).
  for (const f of judgedFields()) {
    if (!isDaily(f.key)) {
      const ws = weekStreak(rows, f.key);
      if (ws.current >= 2 && ws.current === ws.longest) {
        out.push({ tone: "good", title: `${fname(f.key)}: ${ws.current} weeks on target`, detail: `${targetLabel(f.key)} hit ${ws.current} weeks running — your best run.`, score: 0.62 });
      }
      continue;
    }
    const st = computeStreak(settled(rows), f.key);
    if (st.current >= 3 && st.current === st.longest) {
      out.push({ tone: "good", title: `Record streak: ${fname(f.key)}`, detail: `${st.current} days straight — your longest ever.`, score: 0.65 });
    } else if (st.current >= 3 && st.longest - st.current <= 2) {
      const k = st.longest - st.current + 1;
      out.push({ tone: "good", title: `${fname(f.key)}: ${st.current}-day streak`, detail: `${k} more day${k > 1 ? "s" : ""} beats your record of ${st.longest}.`, score: 0.55 });
    }
  }

  // 4. Weekday weak spots: a habit that reliably drops on one day of the week.
  for (const f of judgedFields()) {
    let worst: { day: string; rate: number; other: number } | null = null;
    for (const day of WEEKDAY_ORDER) {
      const on = history.filter((r) => weekdayName(r.date) === day);
      const off = history.filter((r) => weekdayName(r.date) !== day);
      const a = hitRate(on, f);
      const b = hitRate(off, f);
      if (a.n < 4 || b.n < 8 || a.rate == null || b.rate == null) continue;
      if (b.rate - a.rate >= 0.35 && (!worst || b.rate - a.rate > worst.other - worst.rate)) {
        worst = { day, rate: a.rate, other: b.rate };
      }
    }
    if (worst) {
      out.push({
        tone: "bad",
        title: `${fname(f.key)} drops on ${worst.day}s`,
        detail: `${pct(worst.rate)} on ${worst.day}s vs ${pct(worst.other)} on other days.`,
        score: (worst.other - worst.rate) * 0.9,
      });
    }
  }

  // 5. Links: what an outcome looks like on days a habit was done vs not
  //    (and after 7h+ sleep vs less). Same-day association, not causation.
  out.push(...links(history));

  return out.sort((a, b) => b.score - a.score).slice(0, MAX_INSIGHTS);
}

interface Driver {
  key: string;
  label: string; // "Reading days" / "7h+ sleep"
  on: (r: DailyLog) => boolean | null; // null = not applicable that day
}

function links(rows: DailyLog[]): Insight[] {
  const drivers: Driver[] = habitFields()
    .filter((f) => f.type === "bool")
    .map((f) => ({ key: f.key, label: `${fname(f.key)} days`, on: (r) => (r[f.key] == null ? null : r[f.key] === 1) }));
  const sleep = visibleFields().find((f) => f.type === "sleep");
  if (sleep) {
    drivers.push({
      key: sleep.key,
      label: `${SLEEP_GOOD_H}h+ sleep`,
      on: (r) => (r[sleep.key] == null ? null : (r[sleep.key] as number) >= SLEEP_GOOD_H),
    });
  }

  const found: (Insight & { pair: string })[] = [];
  for (const d of drivers) {
    for (const o of visibleFields()) {
      if (o.key === d.key) continue;
      // Two yes/no habits from one group are usually done
      // together by routine; that link says nothing.
      const df = FIELD_BY_KEY[d.key];
      if (df.type === "bool" && o.type === "bool" && df.group === o.group) continue;
      const yes: number[] = [];
      const no: number[] = [];
      for (const r of rows) {
        const on = d.on(r);
        if (on == null || r[o.key] == null) continue;
        const v = o.type === "bool" || o.rule === "threshold" ? (fieldCounts(r, o.key) ? 1 : 0) : (r[o.key] as number);
        (on ? yes : no).push(v);
      }
      if (yes.length < 6 || no.length < 6) continue;
      const effect = cohenD(yes, no);
      if (effect == null || Math.abs(effect) < 0.6) continue;
      const my = mean(yes) as number;
      const mn = mean(no) as number;
      const asRate = o.type === "bool" || o.rule === "threshold";
      const show = (v: number) => (asRate ? pct(v) : fmtNum(o, v));
      const what = o.rule === "threshold" ? `${fname(o.key)} goal` : fname(o.key);
      found.push({
        pair: [d.key, o.key].sort().join("|"),
        tone: effect > 0 ? "good" : "info",
        title: `${d.label} → ${effect > 0 ? "more" : "less"} ${what}`,
        detail: `${what}: ${show(my)} on ${d.label} vs ${show(mn)} otherwise.`,
        score: Math.min(1, Math.abs(effect) / 1.2) * 0.8,
      });
    }
  }
  // A↔B and B↔A say the same thing between two yes/no habits; keep the stronger.
  const best = new Map<string, Insight & { pair: string }>();
  for (const l of found) if ((best.get(l.pair)?.score ?? -1) < l.score) best.set(l.pair, l);
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 3);
}

// Standardized mean difference with pooled SD; null when there's no spread.
function cohenD(a: number[], b: number[]): number | null {
  const ma = mean(a) as number;
  const mb = mean(b) as number;
  const v = (xs: number[], m: number) => xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
  const pooled = Math.sqrt(((a.length - 1) * v(a, ma) + (b.length - 1) * v(b, mb)) / (a.length + b.length - 2));
  return pooled === 0 ? null : (ma - mb) / pooled;
}

// Hit/miss status per day for the habit strip.
export type DayMark = "hit" | "miss" | "skip" | "none";
export function lastDays(rows: DailyLog[], f: FieldDef, n: number): DayMark[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const [from] = windowDates(n);
  const marks: DayMark[] = [];
  for (let i = 0; i < n; i++) {
    const r = byDate.get(isoDate(addDays(parseIso(from), i)));
    if (!r) marks.push("none");
    else if (r.skipped === 1) marks.push("skip");
    else if (!isComplete(r) || r[f.key] == null) marks.push("none");
    else marks.push(fieldCounts(r, f.key) ? "hit" : "miss");
  }
  return marks;
}


// Rows whose outcome is settled (complete or skipped). An unfinished row would
// otherwise read as "streak broken" for every habit.
export function settled(rows: DailyLog[]): DailyLog[] {
  return rows.filter((r) => r.skipped === 1 || isComplete(r));
}

export interface Alert {
  id: string; // stable per occurrence, so each notification is sent once
  kind: "broken" | "neglected";
  title: string;
  detail: string;
}

const dayDiff = (a: string, b: string) => Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86400000);

export function computeAlerts(rows: DailyLog[]): Alert[] {
  const done = settled(rows);
  if (!done.length) return [];
  const yesterday = windowDates(1)[1];
  const lastDate = done[done.length - 1].date;
  const byDate = new Map(done.map((r) => [r.date, r]));
  const alerts: Alert[] = [];

  for (const f of judgedFields()) {
    if (!isDaily(f.key)) {
      const missed = missedWeeksRunning(rows, f.key);
      const last = missed[0];
      if (last) {
        const before = weekStreak(rows.filter((r) => r.date < last.start), f.key).current;
        if (missed.length === 1 && before >= 2) {
          alerts.push({
            id: `broken:${f.key}:${last.start}`,
            kind: "broken",
            title: `${fname(f.key)} weekly streak broken`,
            detail: `${before} weeks on target, then ${last.hits}/${last.need} last week. Back on it this week.`,
          });
        } else if (missed.length >= 2) {
          alerts.push({
            id: `neglected:${f.key}:${missed.length}`,
            kind: "neglected",
            title: `${fname(f.key)}: under target ${missed.length} weeks running`,
            detail: `Target ${targetLabel(f.key)}. Recent weeks: ${missed.slice(0, 4).map((w) => `${w.hits}/${w.need}`).join(", ")}.`,
          });
        }
      }
      continue;
    }
    // Broken: the latest scored day missed, ending a run of STREAK_MIN+.
    // Only fresh breaks (latest scored day is yesterday or the day before).
    if (dayDiff(lastDate, yesterday) <= 1 && computeStreak(done, f.key).current === 0) {
      const prev = computeStreak(done.filter((r) => r.date < lastDate), f.key).current;
      if (prev >= STREAK_MIN) {
        alerts.push({
          id: `broken:${f.key}:${lastDate}`,
          kind: "broken",
          title: `${fname(f.key)} streak broken`,
          detail: `Your ${prev}-day run ended ${lastDate === yesterday ? "yesterday" : "on " + lastDate.slice(5)}. Get it back today.`,
        });
      }
    }

    // Neglected: walk the calendar (skips are gaps, missing days are misses,
    // as in streaks.ts) and find the last day a STREAK_MIN run was reached.
    const tracked = done.filter((r) => r.skipped !== 1 && r[f.key] != null);
    if (!tracked.length) continue;
    const first = tracked[0].date;
    if (dayDiff(first, yesterday) < NEGLECT_DAYS) continue; // too new to judge
    let run = 0;
    let lastGood: string | null = null;
    for (let d = parseIso(first); isoDate(d) <= yesterday; d = addDays(d, 1)) {
      const r = byDate.get(isoDate(d));
      if (r?.skipped === 1) continue;
      run = r && r[f.key] != null && fieldCounts(r, f.key) ? run + 1 : 0;
      if (run >= STREAK_MIN) lastGood = isoDate(d);
    }
    const since = dayDiff(lastGood ?? first, yesterday);
    if (since >= NEGLECT_DAYS) {
      const recent = hitRate(scoredIn(rows, windowDates(NEGLECT_DAYS)), f);
      alerts.push({
        id: `neglected:${f.key}:${Math.floor(since / 7)}`, // re-notify once a week while it lasts
        kind: "neglected",
        title: `${fname(f.key)}: no streak in ${since} days`,
        detail: `${lastGood ? `Last ${STREAK_MIN}-day run ended ${lastGood.slice(5)}` : `No ${STREAK_MIN}-day run since tracking began`}. Hit ${recent.hits} of the last ${recent.n} days.`,
      });
    }
  }
  // Fresh breaks first, then the longest-neglected.
  return alerts.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "broken" ? -1 : 1));
}

// ---------------------------------------------------------------------------
// Today's focus: the habits most worth doing today, with the reason.
// ---------------------------------------------------------------------------
export interface Focus {
  key: string;
  reason: string;
  urgency: number; // higher = more pressing
}

export function computeFocus(rows: DailyLog[]): Focus[] {
  const today = todayIso();
  const tRow = rows.find((r) => r.date === today);
  const doneToday = (key: string) => tRow != null && tRow[key] != null && fieldCounts(tRow, key);
  const done = settled(rows);
  const daysLeft = 7 - ((parseIso(today).getDay() + 6) % 7); // incl. today
  const out: Focus[] = [];

  for (const f of judgedFields()) {
    if (doneToday(f.key)) continue;
    if (isDaily(f.key)) {
      const st = computeStreak(done, f.key);
      if (st.current >= 2) {
        out.push({ key: f.key, reason: `keep your ${st.current}-day streak alive`, urgency: 3 + st.current / 10 });
      } else if (st.current === 1) {
        out.push({ key: f.key, reason: "make it 2 days in a row", urgency: 1.5 });
      } else {
        const r14 = hitRate(scoredIn(rows, windowDates(14)), f);
        if (r14.n >= 7 && (r14.rate ?? 0) < 0.3) out.push({ key: f.key, reason: `restart — ${r14.hits} of the last ${r14.n} days`, urgency: 1 });
      }
    } else {
      const t = weekTally(rows, f.key, weekStart(today));
      const need = t.need - t.hits;
      if (need <= 0) continue;
      if (need >= daysLeft) out.push({ key: f.key, reason: `${need} more needed, ${daysLeft} day${daysLeft > 1 ? "s" : ""} left — today counts`, urgency: 4 });
      else if (need >= daysLeft - 1) out.push({ key: f.key, reason: `${t.hits}/${t.need} this week — stay on pace`, urgency: 2.5 });
    }
  }
  return out.sort((a, b) => b.urgency - a.urgency);
}

// ---------------------------------------------------------------------------
// Weekly review: how one Mon–Sun week went.
// ---------------------------------------------------------------------------
export interface WeekReview {
  start: string;
  score: number | null;
  prevScore: number | null;
  perHabit: { key: string; att: number | null; hits: number; need: number }[];
}

export function weekReview(rows: DailyLog[], start: string): WeekReview {
  const end = isoDate(addDays(parseIso(start), 6));
  const prevStart = isoDate(addDays(parseIso(start), -7));
  const prevEnd = isoDate(addDays(parseIso(start), -1));
  return {
    start,
    score: periodScore(scoredIn(rows, [start, end])),
    prevScore: periodScore(scoredIn(rows, [prevStart, prevEnd])),
    perHabit: habitFields().map((f) => {
      const t = weekTally(rows, f.key, start);
      return { key: f.key, att: attainment(scoredIn(rows, [start, end]), f), hits: t.hits, need: t.need };
    }),
  };
}

