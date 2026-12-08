import { formatINR } from '../lib/format';

/**
 * Grouped bar chart in plain SVG (no chart library). Each month has one bar per series.
 * series: [{ key, label, color }]
 */
export default function BarChart({ data, series, label = 'Monthly chart' }) {
  const W = 720;
  const H = 220;
  const padL = 48;
  const padB = 28;
  const padT = 10;
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)));
  const groupW = (W - padL) / Math.max(1, data.length);
  const barW = Math.max(4, (groupW - 10) / series.length);
  const yTicks = [0, 0.5, 1].map((f) => ({ v: max * f, y: H - padB - f * (H - padB - padT) }));

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full">
        {yTicks.map((t) => (
          <g key={t.y}>
            <line x1={padL} x2={W} y1={t.y} y2={t.y} stroke="#e2e8f0" />
            <text x={padL - 6} y={t.y + 4} textAnchor="end" fontSize="10" fill="#64748b">
              {Math.round(t.v / 1000)}k
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = padL + i * groupW + 5;
          return (
            <g key={d.month}>
              {series.map((s, j) => {
                const v = Number(d[s.key]) || 0;
                const h = (v / max) * (H - padB - padT);
                return (
                  <rect key={s.key} x={x0 + j * barW} y={H - padB - h} width={barW - 2} height={h} fill={s.color}>
                    <title>{`${d.month} · ${s.label}: ${formatINR(v)}`}</title>
                  </rect>
                );
              })}
              <text x={x0 + (barW * series.length) / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="#475569">
                {d.month.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} />{s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
