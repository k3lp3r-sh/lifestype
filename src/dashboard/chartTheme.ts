// Recharts needs concrete color values, so we read the current CSS tokens at
// render time. Sections re-render on theme change (the section wrapper is keyed
// by theme), so these re-read the freshly-applied palette.

export interface ChartPalette {
  accent: string;
  danger: string;
  ink: string;
  muted: string;
  faint: string;
  line: string;
  surface: string;
  accentSoft: string;
}

export function chartPalette(): ChartPalette {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  const rgb = (n: string) => `rgb(${v(n)})`;
  return {
    accent: rgb("--accent-rgb"),
    danger: rgb("--danger-rgb"),
    ink: rgb("--ink-rgb"),
    muted: rgb("--muted-rgb"),
    faint: rgb("--faint-rgb"),
    line: rgb("--line-rgb"),
    surface: rgb("--surface-rgb"),
    accentSoft: `rgb(${v("--accent-rgb")} / 0.08)`,
  };
}

export const axisProps = (p: ChartPalette) => ({
  stroke: p.faint,
  tick: { fill: p.muted, fontSize: 11 },
});

export const gridProps = (p: ChartPalette) => ({
  stroke: p.line,
  strokeDasharray: "3 3",
});

export const tooltipProps = (p: ChartPalette) => ({
  contentStyle: {
    background: p.surface,
    border: `1px solid ${p.line}`,
    borderRadius: 8,
    color: p.ink,
    fontSize: 12,
  },
  labelStyle: { color: p.muted },
  cursor: { fill: p.accentSoft },
});
