import { useEffect, useState, useCallback } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emit, listen } from "@tauri-apps/api/event";
import type { DailyLog } from "../shared/types";
import { getAllDays, initFieldConfig } from "../shared/db";
import { FIELDS } from "../shared/fields";
import { getStoredTheme, setTheme, type Theme } from "../shared/themeMode";
import { RangeKey } from "./metrics";
import { Overview } from "./sections/Overview";
import { Trends } from "./sections/Trends";
import { Patterns } from "./sections/Patterns";
import { Correlations } from "./sections/Correlations";
import { Sleep } from "./sections/Sleep";
import { Review } from "./sections/Review";
import { HabitManager } from "./HabitManager";
import { DATA_CHANGED } from "../shared/events";

type Tab = "Overview" | "Review" | "Trends" | "Patterns" | "Correlations" | "Sleep";
const TABS: Tab[] = ["Overview", "Review", "Trends", "Patterns", "Correlations", "Sleep"];
const RANGES: RangeKey[] = ["week", "month", "all"];

export function Dashboard() {
  const [rows, setRows] = useState<DailyLog[]>([]);
  const [tab, setTab] = useState<Tab>("Overview");
  const [range, setRange] = useState<RangeKey>("month");
  const [theme, setThemeState] = useState<Theme>(getStoredTheme());
  const [manage, setManage] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    await initFieldConfig(); // custom names / hidden fields, before rows render
    setRows(await getAllDays());
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The dashboard and the desktop panel are separate windows over one DB:
  // any write (here or in the widget) broadcasts, and every window reloads.
  useEffect(() => {
    const unlisten = listen(DATA_CHANGED, () => void load());
    return () => void unlisten.then((fn) => fn());
  }, [load]);
  const changed = useCallback(() => void emit(DATA_CHANGED), []);

  // Closing the dashboard just hides it, so the app keeps running in the
  // background (widget scheduler + tray stay alive). Reopen from the tray.
  useEffect(() => {
    const w = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    w.onCloseRequested((e) => {
      e.preventDefault();
      void w.hide();
    }).then((fn) => (unlisten = fn));
    return () => unlisten?.();
  }, []);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next); // applies data-theme synchronously before the re-render
    setThemeState(next);
  };

  return (
    <div className="dash">
      <header className="dash-head">
        <div className="brand">Lifestype</div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t} className={"tab" + (t === tab ? " active" : "")} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="range">
          {RANGES.map((r) => (
            <button key={r} className={"range-btn" + (r === range ? " active" : "")} onClick={() => setRange(r)}>
              {r}
            </button>
          ))}
        </div>
        <button className="theme-toggle" onClick={() => setManage(true)} title="Manage habits">
          ⚙
        </button>
        <button className="theme-toggle" onClick={toggleTheme} title="Toggle theme">
          {theme === "dark" ? "☀" : "☾"}
        </button>
      </header>

      <main className="dash-body" key={theme}>
        {loaded && FIELDS.length === 0 && (
          <section className="card">
            <div className="card-head">
              <h2>Welcome. Start by adding the habits you want to track.</h2>
              <button className="add-btn" onClick={() => setManage(true)}>＋ Add habits</button>
            </div>
          </section>
        )}
        {(rows.length === 0 || FIELDS.length === 0) && tab !== "Overview" ? (
          <div className="empty-state">
            <p>No data yet.</p>
            <p className="dim">Fill the widget each morning — your days will show up here.</p>
          </div>
        ) : (
          <>
            {tab === "Overview" && <Overview rows={rows} range={range} onDataChange={changed} />}
            {tab === "Review" && <Review rows={rows} />}
            {tab === "Trends" && <Trends rows={rows} range={range} />}
            {tab === "Patterns" && <Patterns rows={rows} range={range} />}
            {tab === "Correlations" && <Correlations rows={rows} range={range} />}
            {tab === "Sleep" && <Sleep rows={rows} range={range} />}
          </>
        )}
      </main>

      {manage && <HabitManager onClose={() => setManage(false)} onSaved={changed} />}
    </div>
  );
}
