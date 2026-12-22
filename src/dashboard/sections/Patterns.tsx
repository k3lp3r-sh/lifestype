import { useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import type { DailyLog, FieldKey } from "../../shared/types";
import { FIELDS, fname } from "../../shared/fields";
import { weekdayName, WEEKDAY_ORDER } from "../../shared/dates";
import { isBoolField, numericValue, RangeKey, scoredRows } from "../metrics";
import { chartPalette, axisProps, gridProps, tooltipProps } from "../chartTheme";

export function Patterns({ rows, range }: { rows: DailyLog[]; range: RangeKey }) {
  const [field, setField] = useState<FieldKey>(FIELDS[0].key);
  const bool = isBoolField(field);
  const p = chartPalette();

  const buckets: Record<string, number[]> = {};
  for (const d of WEEKDAY_ORDER) buckets[d] = [];
  for (const r of scoredRows(rows, range)) {
    const v = numericValue(r, field);
    if (v != null) buckets[weekdayName(r.date)].push(v);
  }

  const data = WEEKDAY_ORDER.map((d) => {
    const vals = buckets[d];
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    return { day: d, value: bool ? Math.round(avg * 100) : Math.round(avg * 100) / 100, n: vals.length };
  });

  return (
    <div>
      <div className="controls">
        <label>Metric</label>
        <select value={field} onChange={(e) => setField(e.target.value as FieldKey)}>
          {FIELDS.map((f) => (
            <option key={f.key} value={f.key}>{fname(f.key)}</option>
          ))}
        </select>
        <span className="pill-inline">{bool ? "completion % by weekday" : "average by weekday"}</span>
      </div>

      <section className="card">
        <h2>{fname(field)} — by day of week</h2>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
            <CartesianGrid {...gridProps(p)} />
            <XAxis dataKey="day" {...axisProps(p)} />
            <YAxis {...axisProps(p)} />
            <Tooltip {...tooltipProps(p)} formatter={(v: number) => (bool ? `${v}%` : v)} />
            <Bar dataKey="value" fill={p.accent} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  );
}
