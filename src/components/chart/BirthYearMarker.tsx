import { memo } from 'react';
import type { Scales } from '../../utils/chartMath';

interface Props {
  year: number;
  scales: Scales;
}

/** Dashed vertical line at the user's birth year with a "Born YYYY" pill on top. Memoized. */
export const BirthYearMarker = memo(function BirthYearMarker({ year, scales }: Props) {
  const { plot, x } = scales;
  const px = x(year);
  const half = 33;

  return (
    <g pointerEvents="none">
      <line
        x1={px}
        x2={px}
        y1={plot.y}
        y2={plot.y + plot.h}
        stroke="rgba(255,255,255,0.32)"
        strokeDasharray="3 4"
        strokeWidth={1.1}
      />
      <g transform={`translate(${Math.min(Math.max(px, plot.x + half), plot.x + plot.w - half)} ${plot.y - 10})`}>
        <rect
          x={-half}
          y={-10}
          width={half * 2}
          height={20}
          rx={6}
          fill="#1c1f28"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={1}
        />
        <text
          x={0}
          y={0}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={10.5}
          fontWeight={500}
          fill="#eef0f5"
          className="font-mono tabular-nums"
        >
          Born {year}
        </text>
      </g>
    </g>
  );
});
