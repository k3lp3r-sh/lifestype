import { useCallback, useEffect, useState, type ReactElement } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine,
} from "recharts";
import type { DailyLog } from "../shared/types";
import { fname, isComplete, FIELD_BY_KEY, fieldCounts, sleepField, visibleFields, type FieldDef } from "../shared/fields";
import { computeStreak } from "../shared/streaks";
import { getAllDays, initFieldConfig, setDayValue } from "../shared/db";
import { prettyDate } from "../shared/dates";
import { DATA_CHANGED } from "../shared/events";
import { isDaily, isLogOnly, targetLabel, todayIso, weekStart, weekStreak, weekTally } from "../shared/targets";
import { chartPalette, axisProps, gridProps, tooltipProps } from "../dashboard/chartTheme";
import {
  computeInsights, computeAlerts, computeFocus, habitFields, hitRate, avgOf, dayScore, lastDays, periodScore,
  scoredIn, settled, windowDates, type Insight,
} from "./insights";
import { notifyNewAlerts, notifyOncePerDay } from "./notify";
import { checkReminders } from "./reminders";

const REFRESH_MS = 10 * 60 * 1000; // also catches the date rolling over
const TICK_MS = 60 * 1000; // reminders + clock
const MAX_ALERTS = 4; // the rest collapse into "+N more"
const MAX_INSIGHTS = 4;
const TONE_ICON: Record<Insight["tone"], string> = { good: "▲", bad: "▼", info: "●" };

function greeting(h: number): string {
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function Panel() {
  const [rows, setRows] = useState<DailyLog[]>([]);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    await initFieldConfig();
    const all = await getAllDays();
    setRows(all);
    setLoadedAt(new Date());
    void notifyNewAlerts(computeAlerts(all));
    void checkReminders(all);
  }, []);

  useEffect(() => {
    void load();
    const refresh = window.setInterval(() => void load(), REFRESH_MS);
    const tick = window.setInterval(() => setNow(new Date()), TICK_MS);
    const unlisten = listen(DATA_CHANGED, () => void load());
    return () => {
      window.clearInterval(refresh);
      window.clearInterval(tick);
      void unlisten.then((fn) => fn());
    };
  }, [load]);

  // Reminders run on the minute tick against the latest rows.
  useEffect(() => {
    if (loadedAt) void checkReminders(rows, now);
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loadedAt) return null;

  const today = todayIso();
  const todayRow = rows.find((r) => r.date === today) ?? null;
  const setToday = async (key: string, v: number | null) => {
    const before = weekTally(rows, key, weekStart(today));
    await setDayValue(today, key, v);
    await emit(DATA_CHANGED); // reloads this panel and the dashboard
    // Celebrate the tick that completes a weekly target.
    if (!isDaily(key) && before.hits < before.need) {
      const after = weekTally(await getAllDays(), key, weekStart(today));
      if (after.hits >= after.need) {
        void notifyOncePerDay(`met:${key}:${before.start}`, today, `${fname(key)}: weekly target hit`, `${after.hits}/${after.need} this week. Nice.`);
      }
    }
  };

  const week = scoredIn(rows, windowDates(7));
  const prevWeek = scoredIn(rows, windowDates(7, 1));
  const month = scoredIn(rows, windowDates(30));
  const insights = computeInsights(rows).slice(0, MAX_INSIGHTS);
  const alerts = computeAlerts(rows);
  const focus = computeFocus(rows).slice(0, 3);
  const habits = habitFields();

  const wkScore = periodScore(week);
  const prevScore = periodScore(prevWeek);
  const ticked = habits.filter((f) => todayRow?.[f.key] != null && fieldCounts(todayRow, f.key)).length;
  const sleepF = sleepField();
  const sleepAvg = sleepF ? avgOf(week, sleepF) : null;
  const lastSleep = sleepF && ([...rows].reverse().find((r) => r.skipped !== 1 && r[sleepF.key] != null)?.[sleepF.key] as number | undefined);
  // The first hours habit gets a tile and a chart.
  const hoursF = visibleFields().find((f) => f.type === "number");
  const hoursTotal = hoursF ? week.reduce((s, r) => s + ((r[hoursF.key] as number | null) ?? 0), 0) : 0;
  const [mFrom, mTo] = windowDates(30);
  const logged = rows.filter((r) => r.date >= mFrom && r.date <= mTo && r.skipped !== 1 && isComplete(r)).length;
  const dow = (now.getDay() + 6) % 7; // 0 = Monday

  const p = chartPalette();
  const scoreData = month.map((r) => ({ date: r.date.slice(5), value: Math.round((dayScore(r) ?? 0) * 100) }));
  const series = (key: string) => month.filter((r) => r[key] != null).map((r) => ({ date: r.date.slice(5), value: r[key] as number }));
  const weekly = Array.from({ length: 12 }, (_, i) => {
    const [from] = windowDates(7, 11 - i);
    const s = periodScore(scoredIn(rows, windowDates(7, 11 - i)));
    return { week: from.slice(5), value: s == null ? null : Math.round(s * 100) };
  });

  return (
    <div className="pn">
      <header className="pn-head">
        <div>
          <div className="pn-greet">{greeting(now.getHours())}</div>
          <div className="pn-date">
            {prettyDate(today)} · {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </div>
        </div>
        <div className="pn-week" title="This week">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className={i < dow ? "past" : i === dow ? "now" : ""}>{d}</span>
          ))}
        </div>
      </header>

      <div className="pn-hero">
        <Ring value={wkScore} label="on target · 7d"
          sub={wkScore != null && prevScore != null ? Math.round((wkScore - prevScore) * 100) : null} />
        <div className="pn-tiles">
          <Tile label="Today" value={`${ticked}/${habits.length}`} sub="habits ticked" />
          <Tile label="Days logged · 30d" value={`${logged}/30`} />
          {sleepF && <Tile label="Sleep · 7d avg" value={sleepAvg == null ? "—" : `${sleepAvg.toFixed(1)}h`}
            sub={lastSleep == null ? undefined : `last night ${lastSleep}h`} />}
          {hoursF && <Tile label={`${fname(hoursF.key)} · 7d`} value={`${hoursTotal.toFixed(1)}h`} />}
        </div>
      </div>

      <section className="pn-card pn-focus">
        <h2>Today's focus</h2>
        {focus.length === 0 ? (
          <p className="pn-empty">{habits.length === 0
            ? "No habits yet. Open the dashboard from the tray and add yours with ⚙."
            : "Nothing at risk. Everything that matters today is done or on pace."}</p>
        ) : (
          <ol>
            {focus.map((f) => (
              <li key={f.key}>
                <TodayControl f={FIELD_BY_KEY[f.key]} row={todayRow} onSet={setToday} />
                <div>
                  <div className="fo-name">{fname(f.key)}</div>
                  <div className="fo-why">{f.reason}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {alerts.length > 0 && (
        <section className="pn-card pn-alerts">
          <h2>Alerts · {alerts.length}</h2>
          <ul>
            {alerts.slice(0, MAX_ALERTS).map((a) => (
              <li key={a.id} className={`al al-${a.kind}`}>
                <span className="al-icon" aria-hidden>{a.kind === "broken" ? "✕" : "!"}</span>
                <div>
                  <div className="al-title">{a.title}</div>
                  <div className="al-detail">{a.detail}</div>
                </div>
              </li>
            ))}
          </ul>
          {alerts.length > MAX_ALERTS && (
            <p className="pn-foot">+{alerts.length - MAX_ALERTS} more: {alerts.slice(MAX_ALERTS).map((a) => a.title.split(":")[0].replace(/ (weekly )?streak broken$/, "")).join(", ")}</p>
          )}
        </section>
      )}

      {insights.length > 0 && (
        <section className="pn-card">
          <h2>What the data says</h2>
          <ul className="pn-insights">
            {insights.map((i, k) => (
              <li key={k} className={`ins ins-${i.tone}`}>
                <span className="ins-icon" aria-label={i.tone}>{TONE_ICON[i.tone]}</span>
                <div>
                  <div className="ins-title">{i.title}</div>
                  <div className="ins-detail">{i.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="pn-charts">
        <ChartCard title="Daily habits · 30d">
          <BarChart data={scoreData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid {...gridProps(p)} vertical={false} />
            <XAxis dataKey="date" {...axisProps(p)} interval="preserveStartEnd" minTickGap={24} />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} {...axisProps(p)} />
            <Tooltip {...tooltipProps(p)} formatter={(v: number) => [`${v}%`, "daily habits hit"]} />
            <Bar dataKey="value" fill={p.accent} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartCard>
        <ChartCard title="On target · 12 wk">
          <LineChart data={weekly} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid {...gridProps(p)} vertical={false} />
            <XAxis dataKey="week" {...axisProps(p)} interval="preserveStartEnd" minTickGap={24} />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} {...axisProps(p)} />
            <Tooltip {...tooltipProps(p)} formatter={(v: number) => [`${v}%`, "on target"]} labelFormatter={(l) => `week of ${l}`} />
            <Line type="monotone" dataKey="value" stroke={p.accent} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls />
          </LineChart>
        </ChartCard>
        {sleepF && <ChartCard title="Sleep · 30d">
          <LineChart data={series(sleepF.key)} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid {...gridProps(p)} vertical={false} />
            <XAxis dataKey="date" {...axisProps(p)} interval="preserveStartEnd" minTickGap={24} />
            <YAxis domain={["dataMin - 1", "dataMax + 1"]} allowDecimals={false} {...axisProps(p)} />
            <ReferenceLine y={7} stroke={p.faint} strokeDasharray="4 4" />
            <Tooltip {...tooltipProps(p)} formatter={(v: number) => [`${v}h`, "sleep"]} />
            <Line type="monotone" dataKey="value" stroke={p.accent} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          </LineChart>
        </ChartCard>}
        {hoursF && (
          <ChartCard title={`${fname(hoursF.key)} · 30d`}>
            <BarChart data={series(hoursF.key)} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid {...gridProps(p)} vertical={false} />
              <XAxis dataKey="date" {...axisProps(p)} interval="preserveStartEnd" minTickGap={24} />
              <YAxis allowDecimals={false} {...axisProps(p)} />
              <Tooltip {...tooltipProps(p)} formatter={(v: number) => [`${v}h`, fname(hoursF.key)]} />
              <Bar dataKey="value" fill={p.accent} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
        )}
      </div>

      <section className="pn-card">
        <h2>Habits</h2>
        <table className="pn-habits">
          <thead>
            <tr>
              <th>Habit</th>
              <th>Today</th>
              <th>Last 14 days</th>
              <th>This week</th>
              <th>30d</th>
              <th>Streak</th>
            </tr>
          </thead>
          <tbody>
            {habits.map((f) => {
              const daily = isDaily(f.key);
              const logOnly = isLogOnly(f.key);
              const r30 = hitRate(month, f);
              const wk = weekTally(rows, f.key, weekStart(today));
              const ds = daily ? computeStreak(settled(rows), f.key) : null;
              const ws = daily || logOnly ? null : weekStreak(rows, f.key);
              const met = !logOnly && wk.hits >= wk.need;
              return (
                <tr key={f.key}>
                  <td className="h-name">
                    {fname(f.key)} <span className="h-target">{targetLabel(f.key)}</span>
                  </td>
                  <td><TodayControl f={f} row={todayRow} onSet={setToday} /></td>
                  <td>
                    <div className="h-dots">
                      {lastDays(rows, f, 14).map((m, i) => (
                        // Log-only habits have no "missed": a day without it is just a day off.
                        <i key={i} className={`dot d-${logOnly && m === "miss" ? "off" : m}`} />
                      ))}
                    </div>
                  </td>
                  <td className={"h-week" + (met ? " up" : "")}>
                    {logOnly ? `${wk.hits} this wk` : `${wk.hits}/${wk.need}${met ? " ✓" : ""}`}
                  </td>
                  {logOnly ? (
                    <td className="h-rate h-log">{r30.hits} day{r30.hits === 1 ? "" : "s"}</td>
                  ) : (
                    <td className="h-rate">
                      <div className="h-bar"><span style={{ width: `${(r30.rate ?? 0) * 100}%` }} /></div>
                      <span>{r30.rate == null ? "—" : `${Math.round(r30.rate * 100)}%`}</span>
                    </td>
                  )}
                  <td className="h-streak">
                    {ds && <>{ds.current || "—"}<span className="dim"> / {ds.longest}d</span></>}
                    {ws && <>{ws.current || "—"}<span className="dim"> / {ws.longest}w</span></>}
                    {logOnly && <span className="dim">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="pn-legend">
          <span><i className="dot d-hit" /> hit</span>
          <span><i className="dot d-miss" /> missed</span>
          <span><i className="dot d-skip" /> skipped</span>
          <span><i className="dot d-none" /> no entry</span>
          <span className="dim">Today: tap to tick ✓ / ✕ — the 05:45 check-in comes pre-filled · streak = current / best (days or weeks)</span>
        </div>
      </section>
    </div>
  );
}

// Live check-off for today. Yes/no cycles blank → ✓ → ✕ → blank; hours and
// counts step with − / +.
function TodayControl({ f, row, onSet }: { f: FieldDef; row: DailyLog | null; onSet: (k: string, v: number | null) => void }) {
  const v = row?.[f.key] as number | null | undefined;
  if (f.type === "bool") {
    const next = v == null ? 1 : v === 1 ? 0 : null;
    return (
      <button className={"tc tc-bool " + (v === 1 ? "yes" : v === 0 ? "no" : "")} onClick={() => onSet(f.key, next)}
        title={v == null ? "Mark done" : v === 1 ? "Mark not done" : "Clear"}>
        {v === 1 ? "✓" : v === 0 ? "✕" : ""}
      </button>
    );
  }
  const step = f.type === "int" ? 1 : 0.5;
  const hit = row != null && v != null && fieldCounts(row, f.key);
  return (
    <span className={"tc tc-num" + (hit ? " yes" : "")}>
      <button onClick={() => onSet(f.key, v == null || v <= 0 ? null : Math.max(0, v - step))} title="Less">−</button>
      <span className="tc-v">{v == null ? "—" : f.type === "int" ? v : `${v}h`}</span>
      <button onClick={() => onSet(f.key, (v ?? 0) + step)} title="More">+</button>
    </span>
  );
}

function Ring({ value, label, sub }: { value: number | null; label: string; sub: number | null }) {
  const R = 46;
  const C = 2 * Math.PI * R;
  const frac = value ?? 0;
  return (
    <div className="pn-ring">
      <svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label={`${Math.round(frac * 100)}% ${label}`}>
        <circle cx="60" cy="60" r={R} className="ring-track" />
        <circle cx="60" cy="60" r={R} className="ring-fill" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 60 60)" />
        <text x="60" y="58" className="ring-num">{value == null ? "—" : `${Math.round(frac * 100)}%`}</text>
        <text x="60" y="77" className="ring-label">{label}</text>
      </svg>
      {sub != null && (
        <div className={"t-sub " + (sub > 0 ? "up" : sub < 0 ? "down" : "")}>
          {sub > 0 ? "▲" : sub < 0 ? "▼" : "±"} {Math.abs(sub)} pts vs last wk
        </div>
      )}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: ReactElement }) {
  return (
    <section className="pn-card">
      <h2>{title}</h2>
      <ResponsiveContainer width="100%" height={100}>{children}</ResponsiveContainer>
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="pn-tile">
      <div className="t-label">{label}</div>
      <div className="t-value">{value}</div>
      {sub && <div className="t-sub">{sub}</div>}
    </div>
  );
}
