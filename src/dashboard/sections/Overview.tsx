import { useState, Fragment } from "react";
import type { ReactNode, MouseEvent as ReactMouseEvent } from "react";
import type { DailyLog } from "../../shared/types";
import { FIELDS, visibleFields, fieldsForDate, fname, isComplete } from "../../shared/fields";
import { computeStreak } from "../../shared/streaks";
import { isDaily, isLogOnly, targetLabel, weekStreak } from "../../shared/targets";
import { addDays, isoDate, parseIso, prettyDate, startOfDay } from "../../shared/dates";
import { rangeCutoff, RangeKey } from "../metrics";
import { LifeClock } from "./Life";
import { PastEntryEditor } from "../PastEntryEditor";

type Status = "complete" | "incomplete" | "skipped" | "future";

function classify(map: Map<string, DailyLog>, ds: string): Status {
  const r = map.get(ds);
  if (!r) return "incomplete";
  if (r.skipped === 1) return "skipped";
  return isComplete(r) ? "complete" : "incomplete";
}

interface Tip {
  date: string;
  status: Status;
  row: DailyLog | null;
  x: number;
  y: number;
}

interface EditTarget {
  date: string;
  existing: DailyLog | null;
  editableDate: boolean;
}

export function Overview({
  rows,
  range,
  onDataChange,
}: {
  rows: DailyLog[];
  range: RangeKey;
  onDataChange: () => void;
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const today = startOfDay(new Date());
  const earliest = rows.length ? parseIso(rows[0].date) : today;
  const cutoffStr = rangeCutoff(range);
  const start = cutoffStr ? parseIso(cutoffStr) : earliest;

  let complete = 0;
  let incomplete = 0;
  let skipped = 0;
  for (let d = new Date(start); d.getTime() <= today.getTime(); d = addDays(d, 1)) {
    const s = classify(byDate, isoDate(d));
    if (s === "complete") complete++;
    else if (s === "skipped") skipped++;
    else incomplete++;
  }
  const rate = complete + incomplete > 0 ? Math.round((100 * complete) / (complete + incomplete)) : 0;

  const HEAT_WEEKS = 18;
  const heatStart = addDays(today, -(HEAT_WEEKS * 7 - 1));
  heatStart.setDate(heatStart.getDate() - heatStart.getDay());
  const columns: { date: string; status: Status }[][] = [];
  for (let w = 0; w < HEAT_WEEKS + 1; w++) {
    const col: { date: string; status: Status }[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const d = addDays(heatStart, w * 7 + dow);
      const st: Status = d.getTime() > today.getTime() ? "future" : classify(byDate, isoDate(d));
      col.push({ date: isoDate(d), status: st });
    }
    columns.push(col);
  }

  const showTip = (e: ReactMouseEvent, date: string, status: Status) => {
    setTip({ date, status, row: byDate.get(date) ?? null, x: e.clientX, y: e.clientY });
  };
  const openEdit = (date: string, editableDate: boolean) => {
    setTip(null);
    setEdit({ date, existing: byDate.get(date) ?? null, editableDate });
  };

  return (
    <div className="ov">
      <div className="ov-top">
        <div className="ov-main">
          <div className="stat-row">
            <Stat label="Completion rate" value={`${rate}%`} sub={`${complete} complete · ${range}`} />
            <Stat label="Days skipped" value={String(skipped)} sub={`in ${range}`} />
            <Stat label="Days tracked" value={String(rows.filter((r) => r.skipped !== 1).length)} sub="all time" />
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Calendar</h2>
              <button className="add-btn" onClick={() => openEdit(isoDate(addDays(today, -1)), true)}>
                ＋ Add entry
              </button>
            </div>
            <div className="heat">
              {columns.map((col, i) => (
                <div className="heat-col" key={i}>
                  {col.map((cell) =>
                    cell.status === "future" ? (
                      <div key={cell.date} className="heat-cell hc-future" />
                    ) : (
                      <div
                        key={cell.date}
                        className={`heat-cell clickable hc-${cell.status}`}
                        onMouseEnter={(e) => showTip(e, cell.date, cell.status)}
                        onMouseMove={(e) => showTip(e, cell.date, cell.status)}
                        onMouseLeave={() => setTip(null)}
                        onClick={() => openEdit(cell.date, false)}
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
            <div className="heat-legend">
              <span><i className="hc-complete" /> complete</span>
              <span><i className="hc-incomplete" /> incomplete</span>
              <span><i className="hc-skipped" /> skipped</span>
              <span className="heat-hint">click a day to add / edit</span>
            </div>
          </section>
        </div>

        <aside className="ov-side">
          <LifeClock />
        </aside>
      </div>

      <section className="card">
        <h2>Streaks</h2>
        <table className="streak-table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Target</th>
              <th>Current</th>
              <th>Longest</th>
            </tr>
          </thead>
          <tbody>
            {visibleFields().map((f) => {
              // Weekly-target habits streak in weeks; daily ones (and sleep) in days.
              if (isLogOnly(f.key)) {
                return (
                  <tr key={f.key}>
                    <td>{fname(f.key)}</td>
                    <td className="dim">log only</td>
                    <td className="dim">—</td>
                    <td className="dim">—</td>
                  </tr>
                );
              }
              const weekly = f.rule !== "tracked" && !isDaily(f.key);
              const s = weekly ? weekStreak(rows, f.key) : computeStreak(rows, f.key);
              const unit = weekly ? "w" : "d";
              return (
                <tr key={f.key}>
                  <td>{fname(f.key)}</td>
                  <td className="dim">{f.rule === "tracked" ? "—" : targetLabel(f.key)}</td>
                  <td className={s.current > 0 ? "hot" : ""}>{s.current}{unit}</td>
                  <td>{s.longest}{unit}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {tip && !edit && <HeatTip tip={tip} />}
      {edit && (
        <PastEntryEditor
          date={edit.date}
          existing={edit.existing}
          editableDate={edit.editableDate}
          onClose={() => setEdit(null)}
          onSaved={onDataChange}
        />
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}

function HeatTip({ tip }: { tip: Tip }) {
  const TIP_W = 210;
  const left = Math.min(tip.x + 14, window.innerWidth - TIP_W - 8);
  const top = Math.min(tip.y + 14, window.innerHeight - 260);
  const r = tip.row;

  return (
    <div className="heat-tip" style={{ left, top, width: TIP_W }}>
      <div className="heat-tip-head">
        <span className="heat-tip-date">{prettyDate(tip.date)}</span>
        <span className={`heat-tip-status st-${tip.status}`}>{tip.status}</span>
      </div>
      {tip.status === "skipped" ? (
        <div className="heat-tip-empty">Skipped — excluded from streaks &amp; averages.</div>
      ) : r == null ? (
        <div className="heat-tip-empty">No entry — click to add one.</div>
      ) : (
        <DayBreakdown row={r} />
      )}
    </div>
  );
}

function DayBreakdown({ row }: { row: DailyLog }) {
  // Built from the live catalog so user-added habits appear here too. Fields
  // that applied on this date are always listed; a field that doesn't apply
  // (hidden, or not yet started) still shows if the day recorded a value for
  // it, so nothing you entered ever disappears from view.
  const applies = fieldsForDate(row.date);
  const keys = new Set(applies.map((f) => f.key));
  const fields = [...applies, ...FIELDS.filter((f) => !keys.has(f.key) && row[f.key] != null)];

  return (
    <div className="heat-tip-grid">
      {fields.map((f) => {
        const v = row[f.key];
        let cell: ReactNode;
        if (v == null) {
          cell = <span className="v blank">—</span>;
        } else if (f.type === "bool") {
          cell = <span className={"v " + (v === 1 ? "yes" : "no")}>{v === 1 ? "Yes" : "No"}</span>;
        } else if (f.goal != null) {
          cell = <span className={"v " + ((v as number) >= f.goal ? "yes" : "")}>{v}{f.type === "number" ? "h" : ""}</span>;
        } else {
          cell = <span className="v">{v}{f.type === "int" ? "" : "h"}</span>;
        }
        return (
          <Fragment key={f.key}>
            <span className="k">{fname(f.key)}</span>
            {cell}
          </Fragment>
        );
      })}
    </div>
  );
}
