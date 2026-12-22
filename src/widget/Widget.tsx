import { useEffect, useRef, useState, useCallback } from "react";
import { getCurrentWindow, currentMonitor, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import { emit } from "@tauri-apps/api/event";
import { DATA_CHANGED } from "../shared/events";
import { fieldsForDate, FIELD_GROUPS, isComplete, fname } from "../shared/fields";
import { getDay, saveDay, skipDay, initFieldConfig } from "../shared/db";
import { pendingScoredDate, msUntilNextFire, prettyDate } from "../shared/dates";
import { type Bools, type Nums, numValid, formComplete, buildValues } from "../shared/scorecard";

// The widget is either hidden entirely or locked (visible, awaiting the score).
type WidgetState = "loading" | "locked" | "hidden";

const LOCKED_SIZE = { w: 300, h: 520 };
const MARGIN = 12;

const appWindow = getCurrentWindow();

// Size + park the window in the top-right corner, then reveal it.
async function showLocked() {
  await appWindow.setSize(new LogicalSize(LOCKED_SIZE.w, LOCKED_SIZE.h));
  const mon = await currentMonitor();
  if (mon) {
    const sf = mon.scaleFactor;
    const x = mon.position.x / sf + mon.size.width / sf - LOCKED_SIZE.w - MARGIN;
    const y = mon.position.y / sf + MARGIN;
    await appWindow.setPosition(new LogicalPosition(x, y));
  }
  await appWindow.show();
  await appWindow.setFocus();
}


export function Widget() {
  const [state, setState] = useState<WidgetState>("loading");
  const [targetDate, setTargetDate] = useState<string>(pendingScoredDate());
  const [bools, setBools] = useState<Bools>({});
  const [nums, setNums] = useState<Nums>({});
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [prefilled, setPrefilled] = useState(0);

  const stateRef = useRef(state);
  stateRef.current = state;

  const complete = formComplete(bools, nums, targetDate);

  // Arm the widget: hide it if the day is already done, else lock + show.
  const arm = useCallback(async () => {
    // Re-read field config every arm so hidden/renamed habits (edited in the
    // dashboard while this long-lived widget process kept running) take effect.
    await initFieldConfig();
    const date = pendingScoredDate();
    setTargetDate(date);
    const existing = await getDay(date);
    // Nothing to ask when no habit applied that day (e.g. a fresh install).
    const done = fieldsForDate(date).length === 0 || (existing != null && isComplete(existing));
    if (done) {
      setState("hidden");
      await appWindow.hide();
    } else {
      // Pre-fill anything ticked live on the desktop panel during the day.
      const b: Bools = {};
      const n: Nums = {};
      for (const f of fieldsForDate(date)) {
        const v = existing?.[f.key];
        if (v == null) continue;
        if (f.type === "bool") b[f.key] = v === 1 ? 1 : 0;
        else n[f.key] = String(v);
      }
      setBools(b);
      setNums(n);
      setPrefilled(Object.keys(b).length + Object.keys(n).length);
      setConfirmSkip(false);
      setState("locked");
      await showLocked();
    }
  }, []);

  // One-time setup: close interception, initial arm. (Login-autostart is
  // registered from Rust, gated to release builds — see src-tauri/src/lib.rs.)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      unlisten = await appWindow.onCloseRequested((e) => {
        // Friction device, not a lock: only intercept while LOCKED.
        if (stateRef.current === "locked") e.preventDefault();
      });
      await arm(); // arm() reloads field config each time

    })();
    return () => unlisten?.();
  }, [arm]);

  // Scheduler: fire at the next 05:45, then re-arm and re-schedule.
  useEffect(() => {
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        await arm();
        schedule();
      }, msUntilNextFire());
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [arm]);

  const submit = useCallback(async () => {
    if (!formComplete(bools, nums, targetDate)) return;
    await saveDay(targetDate, buildValues(bools, nums, targetDate));
    void emit(DATA_CHANGED); // refresh the dashboard + desktop panel
    setState("hidden");
    await appWindow.hide();
  }, [bools, nums, targetDate]);

  const doSkip = useCallback(async () => {
    await skipDay(targetDate);
    void emit(DATA_CHANGED);
    setState("hidden");
    await appWindow.hide();
  }, [targetDate]);

  // Keyboard: Ctrl+Alt+S = hidden skip hatch; Enter = submit when complete.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (stateRef.current !== "locked") return;
      if (e.ctrlKey && e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        setConfirmSkip(true);
      } else if (e.key === "Enter" && !e.shiftKey && complete) {
        e.preventDefault();
        void submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [complete, submit]);

  // While loading or hidden the window itself is hidden; render nothing.
  if (state !== "locked") return null;

  // Only habits that applied on the scored date (visible + already started).
  const dayFields = fieldsForDate(targetDate);
  const dayGroups = FIELD_GROUPS.filter((g) => dayFields.some((f) => f.group === g));

  return (
    <div className="widget">
      <header className="w-head">
        <div className="w-title">Scoring{prefilled > 0 && <span className="w-prefill"> · {prefilled} pre-filled</span>}</div>
        <div className="w-date">{prettyDate(targetDate)}</div>
      </header>

      <div className="w-body">
        {dayGroups.map((group) => (
          <section className="w-group" key={group}>
            <h3 className="w-group-title">{group}</h3>
            {dayFields.filter((f) => f.group === group).map((f) => {
              if (f.type === "bool") {
                const v = bools[f.key];
                return (
                  <div className="w-row" key={f.key}>
                    <span className="w-label">{fname(f.key)}</span>
                    <div className="w-toggle">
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
                <div className="w-row" key={f.key}>
                  <span className="w-label">
                    {fname(f.key)}
                    {hit && <span className="goal-hit"> {f.goal} ✓</span>}
                  </span>
                  <input
                    className={"w-num" + (numValid(raw) ? " filled" : "")}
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

      <footer className="w-foot">
        {confirmSkip ? (
          <div className="w-skip-confirm">
            <span>Skip today?</span>
            <button className="mini" onClick={() => void doSkip()}>
              Yes, skip
            </button>
            <button className="mini ghost" onClick={() => setConfirmSkip(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <button className="skip-dot" title="Skip today (Ctrl+Alt+S)" onClick={() => setConfirmSkip(true)}>
              ·
            </button>
            <button className="submit" disabled={!complete} onClick={() => void submit()}>
              {complete ? "Done ✓" : "Fill all fields"}
            </button>
          </>
        )}
      </footer>
    </div>
  );
}
