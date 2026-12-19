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
        stroke="#f1f5f9"
        strokeOpacity={0.6}
        strokeDasharray="5 5"
        strokeWidth={1.25}
      />
      <g transform={`translate(${Math.min(Math.max(px, plot.x + half), plot.x + plot.w - half)} ${plot.y - 10})`}>
        <rect x={-half} y={-10} width={half * 2} height={20} rx={10} fill="#f1f5f9" />
        <text x={0} y={3.5} textAnchor="middle" fontSize={11} fontWeight={600} fill="#060b14">
          Born {year}
        </text>
      </g>
    </g>
  );
});
