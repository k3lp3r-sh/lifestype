import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { DailyLog } from "../../shared/types";
import { FIELDS, fname } from "../../shared/fields";
import { addDays, isoDate, parseIso, prettyDate } from "../../shared/dates";
import { isLogOnly, targetLabel, todayIso, weekStart } from "../../shared/targets";
import { habitFields, weekReview, type WeekReview } from "../../panel/insights";
import { checkpoint } from "../../shared/db";

const WEEKS = 12;

// Weekly review: a habits × weeks heatmap of how on-target each week was, a
// report card for the selected week, and data tools (export / backup).
export function Review({ rows }: { rows: DailyLog[] }) {
  const thisWeek = weekStart(todayIso());
  const weeks: WeekReview[] = Array.from({ length: WEEKS }, (_, i) =>
    weekReview(rows, isoDate(addDays(parseIso(thisWeek), -7 * (WEEKS - 1 - i)))),
  );
  // Default to the last finished week; this week is still in progress.
  const [sel, setSel] = useState(WEEKS - 2);
  const w = weeks[sel];
  const delta = w.score != null && w.prevScore != null ? Math.round((w.score - w.prevScore) * 100) : null;
  const ranked = w.perHabit.filter((h) => h.att != null && h.need > 0).sort((a, b) => (b.att as number) - (a.att as number));
  const tracked = w.perHabit.filter((h) => h.need > 0);
  const onTarget = tracked.filter((h) => h.hits >= h.need).length;

  return (
    <div>
      <div className="stat-row">
        <Stat label={sel === WEEKS - 1 ? "This week so far" : `Week of ${prettyDate(w.start)}`} value={pct(w.score)}
          sub={delta == null ? "on target" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} pts vs week before`} />
        <Stat label="Habits on target" value={`${onTarget}/${tracked.length}`} sub="hit their weekly target" />
        <Stat label="Best" value={ranked[0] ? fname(ranked[0].key) : "—"} sub={ranked[0] ? `${ranked[0].hits}/${ranked[0].need}` : ""} />
        <Stat label="Needs work" value={ranked.length > 1 ? fname(ranked[ranked.length - 1].key) : "—"}
          sub={ranked.length > 1 ? `${ranked[ranked.length - 1].hits}/${ranked[ranked.length - 1].need}` : ""} />
      </div>

      <section className="card">
        <h2>Weeks on target</h2>
        <div className="rv-wrap">
          <table className="rv-grid">
            <thead>
              <tr>
                <th />
                {weeks.map((wk, i) => (
                  <th key={wk.start}>
                    <button className={"rv-week" + (i === sel ? " active" : "")} onClick={() => setSel(i)}>
                      {wk.start.slice(5)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {habitFields().map((f, r) => (
                <tr key={f.key}>
                  <td className="rv-name">
                    {fname(f.key)} <span className="dim">{targetLabel(f.key)}</span>
                  </td>
                  {weeks.map((wk, i) => {
                    const h = wk.perHabit[r];
                    if (isLogOnly(f.key)) {
                      // Logged, not judged: just the count, in neutral grey.
                      return (
                        <td key={wk.start}>
                          <div className={"rv-cell rv-log" + (i === sel ? " sel" : "")}
                            style={{ background: `rgb(var(--muted-rgb) / ${0.06 + 0.5 * Math.min(1, h.hits / 7)})` }}
                            title={`${fname(f.key)} · week of ${wk.start}: ${h.hits} day${h.hits === 1 ? "" : "s"}`}
                            onClick={() => setSel(i)}>
                            {h.hits || ""}
                          </div>
                        </td>
                      );
                    }
                    const na = h.att == null || h.need === 0; // not tracked that week
                    const met = !na && h.hits >= h.need;
                    return (
                      <td key={wk.start}>
                        <div
                          className={"rv-cell" + (na ? " rv-na" : "") + (met ? " met" : "") + (i === sel ? " sel" : "")}
                          style={na ? undefined : { background: `rgb(var(--accent-rgb) / ${0.08 + 0.82 * (h.att as number)})` }}
                          title={`${fname(f.key)} · week of ${wk.start}: ${h.hits}/${h.need}`}
                          onClick={() => setSel(i)}
                        >
                          {na ? "" : `${h.hits}/${h.need}`}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="rv-total">
                <td className="rv-name">On target</td>
                {weeks.map((wk, i) => (
                  <td key={wk.start} className={i === sel ? "sel" : ""}>{pct(wk.score)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="heat-legend">
          <span>shade = share of target hit · outlined = target met · grey = logged only (days done) · click a week for its report card</span>
        </div>
      </section>

      <section className="card">
        <h2>Report card · week of {prettyDate(w.start)}</h2>
        {loggedLine(w)}
        <div className="rv-report">
          {ranked.map((h) => (
            <div key={h.key} className={"rv-line" + (h.hits >= h.need ? " met" : "")}>
              <span>{fname(h.key)}</span>
              <div className="rv-bar"><span style={{ width: `${(h.att ?? 0) * 100}%` }} /></div>
              <span className="rv-num">{h.hits}/{h.need}{h.hits >= h.need ? " ✓" : ""}</span>
            </div>
          ))}
          {ranked.length === 0 && <div className="empty">No scored days that week.</div>}
        </div>
      </section>

      <DataTools rows={rows} />
    </div>
  );
}

function DataTools({ rows }: { rows: DailyLog[] }) {
  const [msg, setMsg] = useState<{ text: string; path?: string } | null>(null);

  const exportCsv = async () => {
    const cols = ["date", "skipped", ...FIELDS.map((f) => f.key)];
    const head = ["date", "skipped", ...FIELDS.map((f) => `"${fname(f.key).replace(/"/g, '""')}"`)];
    const lines = [head.join(","), ...rows.map((r) => cols.map((c) => r[c] ?? "").join(","))];
    try {
      const path = await invoke<string>("save_export", { name: `lifestype-export-${todayIso()}.csv`, contents: lines.join("\n") });
      setMsg({ text: `Exported ${rows.length} days`, path });
    } catch (e) {
      setMsg({ text: `Export failed: ${e}` });
    }
  };

  const [info, setInfo] = useState<[string, string | null] | null>(null);
  useEffect(() => {
    void invoke<[string, string | null]>("backups_info").then(setInfo);
  }, [msg]);

  const backupNow = async () => {
    try {
      await checkpoint().catch(() => undefined); // best effort; the WAL is copied too
      const path = await invoke<string>("backup_now");
      setMsg({ text: "Backup saved", path });
    } catch (e) {
      setMsg({ text: `Backup failed: ${e}` });
    }
  };

  const openBackups = () => {
    if (!info) return;
    void invoke("reveal", { path: info[1] ? `${info[0]}\${info[1]}` : info[0] });
  };

  return (
    <section className="card">
      <h2>Your data</h2>
      <p className="dim rv-note">
        A snapshot of the database is saved automatically every day (newest 30 kept). Your history is never deleted.
        {" "}{info?.[1] ? `Last automatic backup: ${info[1].slice(10, 20)}.` : "No automatic backup yet."}
      </p>
      <div className="rv-tools">
        <button className="add-btn" onClick={() => void exportCsv()}>⇩ Export CSV</button>
        <button className="add-btn" onClick={() => void backupNow()}>⛁ Back up now</button>
        <button className="add-btn" onClick={openBackups}>Open backups</button>
        {msg && (
          <span className="rv-msg">
            {msg.text}
            {msg.path && (
              <button className="rv-link" onClick={() => void invoke("reveal", { path: msg.path })}>show in folder</button>
            )}
          </span>
        )}
      </div>
    </section>
  );
}

const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}


// "Logged: Running 3 days, Reading 1 day" for the selected week's log-only habits.
function loggedLine(w: WeekReview) {
  const logged = w.perHabit.filter((h) => isLogOnly(h.key));
  if (!logged.length) return null;
  return (
    <p className="rv-note dim">
      Logged: {logged.map((h) => `${fname(h.key)} ${h.hits} day${h.hits === 1 ? "" : "s"}`).join(" · ")}
    </p>
  );
}
