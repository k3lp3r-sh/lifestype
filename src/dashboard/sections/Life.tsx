import { useEffect, useState } from "react";

// Birth date and expectancy are entered by the user and kept in localStorage.
const KEY = "lifestype-life";
interface LifeConfig {
  birth: string; // datetime-local value, local time
  years: number;
}
function loadLife(): LifeConfig | null {
  const raw = localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as LifeConfig) : null;
}

interface Parts {
  years: number;
  days: number;
  hours: number;
  mins: number;
  secs: number;
}

// Calendar-accurate breakdown of the span from `from` to `to`.
function breakdown(from: Date, to: Date): Parts {
  if (to.getTime() <= from.getTime()) return { years: 0, days: 0, hours: 0, mins: 0, secs: 0 };
  let years = to.getFullYear() - from.getFullYear();
  const anniv = new Date(from);
  anniv.setFullYear(from.getFullYear() + years);
  if (anniv.getTime() > to.getTime()) {
    years -= 1;
    anniv.setFullYear(from.getFullYear() + years);
  }
  let rem = to.getTime() - anniv.getTime();
  const days = Math.floor(rem / 86_400_000);
  rem -= days * 86_400_000;
  const hours = Math.floor(rem / 3_600_000);
  rem -= hours * 3_600_000;
  const mins = Math.floor(rem / 60_000);
  rem -= mins * 60_000;
  const secs = Math.floor(rem / 1000);
  return { years, days, hours, mins, secs };
}

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (p: Parts) => `${p.years}y ${p.days}d ${pad(p.hours)}:${pad(p.mins)}:${pad(p.secs)}`;

// Compact live "life clock" for the Overview sidebar.
export function LifeClock() {
  const [now, setNow] = useState(() => new Date());
  const [life, setLife] = useState(loadLife);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!life || editing) {
    return (
      <LifeForm
        initial={life}
        onSave={(l) => {
          localStorage.setItem(KEY, JSON.stringify(l));
          setLife(l);
          setEditing(false);
        }}
      />
    );
  }

  const BIRTH = new Date(life.birth);
  const DEATH = new Date(BIRTH);
  DEATH.setFullYear(DEATH.getFullYear() + life.years);
  const totalMs = DEATH.getTime() - BIRTH.getTime();
  const passedMs = Math.min(Math.max(now.getTime() - BIRTH.getTime(), 0), totalMs);
  const pct = (passedMs / totalMs) * 100;

  return (
    <section className="card life-card">
      <div className="life-eyebrow">Life · {life.years}y expectancy</div>
      <div className="life-pct">{pct.toFixed(4)}%</div>
      <div className="life-sub">of your life lived</div>
      <div className="life-bar">
        <div className="life-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="life-rows">
        <div className="life-line">
          <span className="k">Lived</span>
          <span className="v">{fmt(breakdown(BIRTH, now))}</span>
        </div>
        <div className="life-line">
          <span className="k">Left</span>
          <span className="v accent">{fmt(breakdown(now, DEATH))}</span>
        </div>
      </div>
      <button className="add-btn life-edit" onClick={() => setEditing(true)}>Edit</button>
    </section>
  );
}

function LifeForm({ initial, onSave }: { initial: LifeConfig | null; onSave: (l: LifeConfig) => void }) {
  const [birth, setBirth] = useState(initial?.birth ?? "");
  const [years, setYears] = useState(String(initial?.years ?? 80));
  const valid = birth !== "" && Number(years) > 0;
  return (
    <section className="card life-card">
      <div className="life-eyebrow">Life clock</div>
      <div className="life-rows">
        <label className="life-line">
          <span className="k">Born</span>
          <input className="habit-name" type="datetime-local" value={birth} onChange={(e) => setBirth(e.target.value)} />
        </label>
        <label className="life-line">
          <span className="k">Expectancy (years)</span>
          <input className="habit-name" type="number" min={1} max={130} value={years} onChange={(e) => setYears(e.target.value)} />
        </label>
        <button className="add-btn" disabled={!valid} onClick={() => onSave({ birth, years: Math.round(Number(years)) })}>
          Save
        </button>
      </div>
    </section>
  );
}
