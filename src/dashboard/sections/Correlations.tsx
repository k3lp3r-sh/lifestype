import { useState } from "react";
import { ResponsiveContainer, ScatterChart, Scatter, XAxis, YAxis, Tooltip, CartesianGrid, ZAxis } from "recharts";
import type { DailyLog, FieldKey } from "../../shared/types";
import { FIELDS, fname, sleepField } from "../../shared/fields";
import { numericValue, pearson, RangeKey, scoredRows } from "../metrics";
import { chartPalette, axisProps, gridProps, tooltipProps } from "../chartTheme";

export function Correlations({ rows, range }: { rows: DailyLog[]; range: RangeKey }) {
  const [xKey, setX] = useState<FieldKey>((sleepField() ?? FIELDS[0]).key);
  const [yKey, setY] = useState<FieldKey>((FIELDS.find((f) => f.type === "number") ?? FIELDS[FIELDS.length - 1]).key);
  const p = chartPalette();

  const pairs: { x: number; y: number; date: string }[] = [];
  for (const r of scoredRows(rows, range)) {
    const x = numericValue(r, xKey);
    const y = numericValue(r, yKey);
    if (x != null && y != null) pairs.push({ x, y, date: r.date });
  }
  const r = pearson(pairs.map((p) => p.x), pairs.map((p) => p.y));
  const strength = Number.isNaN(r)
    ? "not enough data"
    : `${r.toFixed(2)} — ${Math.abs(r) < 0.2 ? "negligible" : Math.abs(r) < 0.4 ? "weak" : Math.abs(r) < 0.6 ? "moderate" : "strong"} ${r < 0 ? "negative" : "positive"}`;

  const sel = (val: FieldKey, on: (k: FieldKey) => void) => (
    <select value={val} onChange={(e) => on(e.target.value as FieldKey)}>
      {FIELDS.map((f) => (
        <option key={f.key} value={f.key}>{fname(f.key)}</option>
      ))}
    </select>
  );

  return (
    <div>
      <div className="controls">
        <label>X</label>
        {sel(xKey, setX)}
        <label>Y</label>
        {sel(yKey, setY)}
        <span className="pill-inline">r = {strength}</span>
      </div>

      <section className="card">
        <h2>{fname(xKey)} vs {fname(yKey)}</h2>
        {pairs.length < 2 ? (
          <div className="empty">Not enough overlapping data in this range.</div>
        ) : (
          <ResponsiveContainer width="100%" height={340}>
            <ScatterChart margin={{ top: 8, right: 16, left: -8, bottom: 4 }}>
              <CartesianGrid {...gridProps(p)} />
              <XAxis type="number" dataKey="x" name={fname(xKey)} {...axisProps(p)} />
              <YAxis type="number" dataKey="y" name={fname(yKey)} {...axisProps(p)} />
              <ZAxis range={[50, 50]} />
              <Tooltip {...tooltipProps(p)} cursor={{ strokeDasharray: "3 3" }} />
              <Scatter data={pairs} fill={p.accent} fillOpacity={0.7} />
            </ScatterChart>
          </ResponsiveContainer>
        )}
      </section>
    </div>
  );
}
