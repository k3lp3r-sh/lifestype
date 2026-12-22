import { useState } from "react";
import type { DailyLog } from "../shared/types";
import { fieldsForDate, FIELD_GROUPS, fname } from "../shared/fields";
import { saveDay, skipDay, deleteDay } from "../shared/db";
import { prettyDate, isoDate, addDays, startOfDay } from "../shared/dates";
import {
  type Bools,
  type Nums,
  boolKeys,
  numKeys,
  numValid,
  formComplete,
  buildValues,
} from "../shared/scorecard";

const yesterdayIso = () => isoDate(addDays(startOfDay(new Date()), -1));

export function PastEntryEditor({
  date,
  existing,
  editableDate,
  onClose,
  onSaved,
}: {
  date: string;
  existing: DailyLog | null;
  editableDate: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [dateStr, setDateStr] = useState(date);
  const [skipped, setSkipped] = useState(existing?.skipped === 1);
  const [bools, setBools] = useState<Bools>(() => {
    const b: Bools = {};
    if (existing && existing.skipped !== 1) {
      for (const k of boolKeys(date)) if (existing[k] != null) b[k] = existing[k] as 0 | 1;
    }
    return b;
  });
  const [nums, setNums] = useState<Nums>(() => {
    const n: Nums = {};
    if (existing && existing.skipped !== 1) {
      for (const k of numKeys(date)) if (existing[k] != null) n[k] = String(existing[k]);
    }
    return n;
  });
  const [busy, setBusy] = useState(false);

  const dayFields = fieldsForDate(dateStr);
  const dayGroups = FIELD_GROUPS.filter((g) => dayFields.some((f) => f.group === g));
  const complete = formComplete(bools, nums, dateStr);
  const canSave = !!dateStr && (skipped || complete);

  const save = async () => {
    if (!canSave || busy) return;
    setBusy(true);
    if (skipped) await skipDay(dateStr);
    else await saveDay(dateStr, buildValues(bools, nums, dateStr));
    onSaved();
    onClose();
  };
  const clear = async () => {
    if (busy) return;
    setBusy(true);
    await deleteDay(dateStr);
    onSaved();
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div>
            <div className="modal-eyebrow">{existing ? "Edit entry" : "Add entry"}</div>
            {editableDate ? (
              <input
                className="modal-date"
                type="date"
                value={dateStr}
                max={yesterdayIso()}
                onChange={(e) => setDateStr(e.target.value)}
              />
            ) : (
              <div className="modal-date-static">{prettyDate(dateStr)}</div>
            )}
          </div>
          <button className="modal-x" onClick={onClose} title="Close">
            ✕
          </button>
        </header>

        <label className="modal-skip">
          <input type="checkbox" checked={skipped} onChange={(e) => setSkipped(e.target.checked)} />
          Mark this day <b>skipped</b> (excluded from streaks &amp; averages)
        </label>

        <div className={"modal-body" + (skipped ? " disabled" : "")}>
          {dayGroups.map((group) => (
            <section className="modal-group" key={group}>
              <h4>{group}</h4>
              {dayFields.filter((f) => f.group === group).map((f) => {
                if (f.type === "bool") {
                  const v = bools[f.key];
                  return (
                    <div className="modal-row" key={f.key}>
                      <span className="modal-label">{fname(f.key)}</span>
                      <div className="modal-toggle">
                        <button
                          className={"tog tog-no" + (v === 0 ? " on" : "")}
                          onClick={() => setBools((b) => ({ ...b, [f.key]: 0 }))}
                        >
                          No
                        </button>
                        <button
                          className={"tog tog-yes" + (v === 1 ? " on" : "")}
                          onClick={() => setBools((b) => ({ ...b, [f.key]: 1 }))}
                        >
                          Yes
                        </button>
                      </div>
                    </div>
                  );
                }
                const raw = nums[f.key] ?? "";
                const hit = f.goal != null && numValid(raw) && Number(raw) >= f.goal;
                return (
                  <div className="modal-row" key={f.key}>
                    <span className="modal-label">
                      {fname(f.key)}
                      {hit && <span className="goal-hit"> {f.goal} ✓</span>}
                    </span>
                    <input
                      className={"modal-num" + (numValid(raw) ? " filled" : "")}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={f.step}
                      value={raw}
                      placeholder={f.type === "int" ? "0" : "0.0"}
                      onChange={(e) => setNums((n) => ({ ...n, [f.key]: e.target.value }))}
                    />
                  </div>
                );
              })}
            </section>
          ))}
        </div>

        <footer className="modal-foot">
          {existing && (
            <button className="modal-btn danger" onClick={() => void clear()} disabled={busy}>
              Delete entry
            </button>
          )}
          <div className="modal-foot-right">
            <button className="modal-btn ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="modal-btn primary" onClick={() => void save()} disabled={!canSave || busy}>
              {skipped ? "Save skipped" : complete ? "Save" : "Fill all fields"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
