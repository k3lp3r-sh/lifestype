import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import type { DailyLog } from "../../shared/types";
import { sleepField } from "../../shared/fields";
import { addDays, isoDate, startOfDay } from "../../shared/dates";
import { mean, RangeKey, scoredRows } from "../metrics";
import { chartPalette, axisProps, gridProps, tooltipProps } from "../chartTheme";

function avgSince(rows: DailyLog[], key: string, days: number | null): number | null {
  const cutoff = days == null ? null : isoDate(addDays(startOfDay(new Date()), -(days - 1)));
  const vals = rows
    .filter((r) => r.skipped !== 1 && r[key] != null && (!cutoff || r.date >= cutoff))
    .map((r) => r[key] as number);
  return mean(vals);
}

function fmt(v: number | null): string {
  return v == null ? "—" : `${v.toFixed(1)}h`;
}

export function Sleep({ rows, range }: { rows: DailyLog[]; range: RangeKey }) {
  const key = sleepField()?.key;
  if (!key) {
    return (
      <div className="empty-state">
        <p>No sleep habit yet.</p>
        <p className="dim">Add one with the type "Sleep" in Manage habits ⚙.</p>
      </div>
    );
  }
  const tracked = rows.filter((r) => r.skipped !== 1 && r[key] != null);
  const lastNight = tracked.length ? (tracked[tracked.length - 1][key] as number) : null;

  const data = scoredRows(rows, range)
    .filter((r) => r[key] != null)
    .map((r) => ({ date: r.date.slice(5), value: r[key] as number }));
  const p = chartPalette();

  return (
    <div>
      <div className="stat-row">
        <Stat label="Last night" value={fmt(lastNight)} />
        <Stat label="Weekly avg" value={fmt(avgSince(rows, key, 7))} />
        <Stat label="Monthly avg" value={fmt(avgSince(rows, key, 30))} />
        <Stat label="Lifetime avg" value={fmt(avgSince(rows, key, null))} />
      </div>

      <section className="card">
        <h2>Sleep duration</h2>
        {data.length === 0 ? (
          <div className="empty">No sleep data in this range.</div>
        ) : (
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid {...gridProps(p)} />
              <XAxis dataKey="date" {...axisProps(p)} />
              <YAxis domain={["dataMin - 1", "dataMax + 1"]} {...axisProps(p)} />
              <Tooltip {...tooltipProps(p)} formatter={(v: number) => `${v}h`} />
              <Line type="monotone" dataKey="value" stroke={p.accent} strokeWidth={2} dot={{ r: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
