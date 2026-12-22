import { useState } from "react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell,
} from "recharts";
import type { DailyLog, FieldKey } from "../../shared/types";
import { FIELDS, fname } from "../../shared/fields";
import { isBoolField, numericValue, RangeKey, scoredRows } from "../metrics";
import { chartPalette, axisProps, gridProps, tooltipProps } from "../chartTheme";

export function Trends({ rows, range }: { rows: DailyLog[]; range: RangeKey }) {
  const [field, setField] = useState<FieldKey>((FIELDS.find((f) => f.type === "number") ?? FIELDS[0]).key);
  const p = chartPalette();
  const data = scoredRows(rows, range)
    .map((r) => ({ date: r.date.slice(5), value: numericValue(r, field) }))
    .filter((d) => d.value != null) as { date: string; value: number }[];

  const bool = isBoolField(field);
  const doneRate = bool && data.length ? Math.round((100 * data.filter((d) => d.value === 1).length) / data.length) : null;

  return (
    <div>
      <div className="controls">
        <label>Metric</label>
        <select value={field} onChange={(e) => setField(e.target.value as FieldKey)}>
          {FIELDS.map((f) => (
            <option key={f.key} value={f.key}>{fname(f.key)}</option>
          ))}
        </select>
        {doneRate != null && <span className="pill-inline">{doneRate}% done</span>}
      </div>

      <section className="card">
        <h2>{fname(field)}</h2>
        {data.length === 0 ? (
          <Empty />
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            {bool ? (
              <BarChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid {...gridProps(p)} />
                <XAxis dataKey="date" {...axisProps(p)} />
                <YAxis domain={[0, 1]} ticks={[0, 1]} tickFormatter={(v) => (v ? "Yes" : "No")} {...axisProps(p)} />
                <Tooltip {...tooltipProps(p)} formatter={(v: number) => (v ? "Yes" : "No")} />
                <Bar dataKey="value" radius={[2, 2, 0, 0]}>
                  {data.map((d, i) => (
                    <Cell key={i} fill={d.value === 1 ? p.accent : p.danger} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <LineChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid {...gridProps(p)} />
                <XAxis dataKey="date" {...axisProps(p)} />
                <YAxis {...axisProps(p)} />
                <Tooltip {...tooltipProps(p)} />
                <Line type="monotone" dataKey="value" stroke={p.accent} strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            )}
          </ResponsiveContainer>
        )}
      </section>
    </div>
  );
}

function Empty() {
  return <div className="empty">No data in this range.</div>;
}
