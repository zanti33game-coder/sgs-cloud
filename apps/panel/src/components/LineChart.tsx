import type { ReactNode, SVGProps } from 'react';

interface Series {
  name: string;
  color: string;
  data: number[];
}

interface Props extends SVGProps<SVGSVGElement> {
  labels: string[];
  series: Series[];
  height?: number;
}

/** Gráfica de líneas SVG pura — sin dependencias externas. */
export function LineChart({ labels, series, height = 260, ...rest }: Props) {
  const W = 800, H = height, PAD = { l: 56, r: 16, t: 12, b: 28 };
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const n = labels.length;
  if (!n) return <div className="empty">Sin datos en el periodo</div>;

  const max = Math.max(...series.flatMap((s) => s.data), 1);
  const x = (i: number) => PAD.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const fmt = (v: number) =>
    v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `$${(v / 1_000).toFixed(0)}K` : String(Math.round(v));

  const ticks = 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} {...rest}>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const v = (max / ticks) * i;
        const yy = PAD.t + ih - (i / ticks) * ih;
        return (
          <g key={i}>
            <line x1={PAD.l} x2={W - PAD.r} y1={yy} y2={yy} stroke="var(--card-border)" strokeDasharray="3 4" />
            <text x={PAD.l - 6} y={yy + 3} textAnchor="end" fontSize="10" fill="var(--text-dim)">{fmt(v)}</text>
          </g>
        );
      })}
      {labels.map((l, i) => (
        <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-dim)">
          {l.length > 10 ? l.slice(0, 10) : l}
        </text>
      ))}
      {series.map((s) => (
        <g key={s.name}>
          <polyline
            fill="none" stroke={s.color} strokeWidth="2"
            points={s.data.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
          />
          {s.data.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color}>
              <title>{`${labels[i]} — ${s.name}: ${fmt(v)}`}</title>
            </circle>
          ))}
        </g>
      ))}
      <g fontSize="11">
        {series.map((s, i) => {
          const total = s.data.reduce((a, b) => a + b, 0);
          const share = series.reduce((a, x) => a + x.data.reduce((p, c) => p + c, 0), 0);
          return (
            <g key={s.name} transform={`translate(${PAD.l + i * 190}, ${PAD.t - 4})`}>
              <rect width="10" height="10" rx="2" fill={s.color} />
              <text x="14" y="9" fill="var(--text-dim)">
                {s.name}: {fmt(total)} ({share ? Math.round((total / share) * 100) : 0}%)
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
