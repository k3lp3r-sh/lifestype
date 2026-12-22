import { useState } from "react";
import type { FieldKey } from "../shared/types";
import { FIELDS, FIELD_GROUPS, FIELD_BY_KEY, customName, isFieldHidden, sleepField, type FieldType } from "../shared/fields";
import { saveFieldConfig, initFieldConfig, addCustomHabit, saveTarget } from "../shared/db";
import { targetOf } from "../shared/targets";

interface Draft {
  name: string; // empty string = use the default name
  hidden: boolean;
  target: number; // days per week; 7 = daily
}

const TARGET_OPTIONS = [7, 6, 5, 4, 3, 2, 1, 0];

// Sentinel value for the category dropdown's "create a new one" entry.
const NEW_GROUP = "new";

// Manage the tracking list: add your own habits, rename any habit, or hide one
// so it drops out of the daily tracker. Habits are backed by real columns, so
// they are hidden rather than deleted — history is never destroyed.
export function HabitManager({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [drafts, setDrafts] = useState<Record<FieldKey, Draft>>(() => {
    const d: Record<FieldKey, Draft> = {};
    for (const f of FIELDS) d[f.key] = { name: customName(f.key) ?? "", hidden: isFieldHidden(f.key), target: targetOf(f.key) };
    return d;
  });
  const [busy, setBusy] = useState(false);

  // New-habit form
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<FieldType>("bool");
  // Category is either one of the existing groups or NEW_GROUP, which reveals a
  // text box for naming a brand-new one.
  const [newGroup, setNewGroup] = useState(FIELD_GROUPS[0] ?? NEW_GROUP);
  const [freshGroup, setFreshGroup] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const creatingGroup = newGroup === NEW_GROUP;

  const set = (key: FieldKey, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const visibleCount = FIELDS.filter((f) => !drafts[f.key]?.hidden).length;

  const group = (creatingGroup ? freshGroup : newGroup).trim();
  const hasGoal = newType === "int" || newType === "number";
  // Optional: the minimum that counts. Blank or 0 = anything above zero counts.
  const goal = hasGoal && Number(newGoal) > 0 ? Number(newGoal) : null;
  const canAdd = !!newName.trim() && !!group && !busy;

  const add = async () => {
    const label = newName.trim();
    if (!canAdd) return;
    setBusy(true);
    setError(null);
    try {
      const key = await addCustomHabit(label, newType, group, goal);
      await initFieldConfig();
      setDrafts((prev) => ({ ...prev, [key]: { name: "", hidden: false, target: 7 } }));
      setNewName("");
      setNewGoal("");
      if (newType === "sleep") setNewType("bool"); // only one sleep habit
      if (creatingGroup) {
        // Keep adding to the category just created.
        setNewGroup(group);
        setFreshGroup("");
      }
      onSaved(); // refresh the dashboard behind the modal
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy || visibleCount === 0) return;
    setBusy(true);
    for (const f of FIELDS) {
      const d = drafts[f.key];
      if (!d) continue;
      await saveFieldConfig(f.key, d.name.trim() || null, d.hidden);
      if (d.target !== targetOf(f.key)) await saveTarget(f.key, d.target);
    }
    await initFieldConfig();
    onSaved();
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal habit-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div>
            <div className="modal-eyebrow">Manage habits</div>
            <div className="modal-date-static">Add your own, rename, set a target (daily, N× per week, or just log it), or hide</div>
          </div>
          <button className="modal-x" onClick={onClose} title="Close">
            ✕
          </button>
        </header>

        <section className="habit-add">
          <input
            className="habit-name"
            type="text"
            value={newName}
            placeholder="New habit name…"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
          />
          <select
            className="habit-select"
            value={newType}
            onChange={(e) => setNewType(e.target.value as FieldType)}
            title="How you record it"
          >
            <option value="bool">Yes / No</option>
            <option value="int">Count</option>
            <option value="number">Hours</option>
            {!sleepField() && <option value="sleep">Sleep</option>}
          </select>
          {hasGoal && (
            <input
              className="habit-select"
              type="number"
              min={0}
              value={newGoal}
              placeholder="Goal"
              title="Minimum that counts as done (optional)"
              onChange={(e) => setNewGoal(e.target.value)}
            />
          )}
          <select
            className="habit-select habit-group"
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
            title="Category"
          >
            {FIELD_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
            <option value={NEW_GROUP}>＋ New category…</option>
          </select>
          <button className="modal-btn primary" onClick={() => void add()} disabled={!canAdd}>
            Add
          </button>
        </section>
        {creatingGroup && (
          <section className="habit-add habit-add-group">
            <input
              className="habit-name"
              type="text"
              value={freshGroup}
              placeholder="New category name…"
              autoFocus
              onChange={(e) => setFreshGroup(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
              }}
            />
          </section>
        )}
        <div className="habit-add-hint">
          {error ?? "Tracking starts today, so days you already completed stay complete."}
        </div>

        <div className="modal-body">
          {FIELD_GROUPS.map((group) => {
            const inGroup = FIELDS.filter((f) => f.group === group);
            if (inGroup.length === 0) return null;
            return (
              <section className="modal-group" key={group}>
                <h4>{group}</h4>
                {inGroup.map((f) => {
                  const d = drafts[f.key] ?? { name: "", hidden: false, target: 7 };
                  return (
                    <div className={"habit-row" + (d.hidden ? " is-hidden" : "")} key={f.key}>
                      <input
                        className="habit-name"
                        type="text"
                        value={d.name}
                        placeholder={FIELD_BY_KEY[f.key]?.short ?? f.key}
                        onChange={(e) => set(f.key, { name: e.target.value })}
                      />
                      {f.rule !== "tracked" && (
                        <select
                          className="habit-select habit-target"
                          value={d.target}
                          onChange={(e) => set(f.key, { target: Number(e.target.value) })}
                          title="Target: how often this should happen"
                        >
                          {TARGET_OPTIONS.map((t) => (
                            <option key={t} value={t}>{t === 7 ? "Daily" : t === 0 ? "Just log it" : `${t}× / week`}</option>
                          ))}
                        </select>
                      )}
                      <button
                        className={"habit-toggle" + (d.hidden ? "" : " on")}
                        onClick={() => set(f.key, { hidden: !d.hidden })}
                        title={d.hidden ? "Hidden — click to track" : "Tracked — click to hide"}
                      >
                        {d.hidden ? "Hidden" : "Tracked"}
                      </button>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>

        <footer className="modal-foot">
          <div className="habit-count">
            {visibleCount === 0 ? "Keep at least one habit tracked" : `${visibleCount} tracked`}
          </div>
          <div className="modal-foot-right">
            <button className="modal-btn ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="modal-btn primary" onClick={() => void save()} disabled={busy || visibleCount === 0}>
              Save
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
