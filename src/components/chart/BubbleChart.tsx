import { memo } from 'react';
import type { Series } from '../../../shared/types';
import { bubbleRadius, type Scales } from '../../utils/chartMath';

interface Props {
  series: Series;
  scales: Scales;
}

const CLOSE_COLOR = '#e5484d'; // passes closer than the Moon: toned semantic highlight
const FAR_COLOR = '#5cc8ff';

/**
 * One circle per close approach: x = date, y = miss distance, area ∝ estimated diameter.
 * The y axis starts at 0 at the bottom, so a lower bubble is a closer pass.
 * Memoized: hover is handled by the overlay, so thousands of circles render exactly once.
 */
export const BubbleChart = memo(function BubbleChart({ series, scales }: Props) {
  const { plot, x, yLeft } = scales;
  const moonLine = yLeft(1);

  return (
    <g>
      {moonLine >= plot.y && moonLine <= plot.y + plot.h && (
        <g pointerEvents="none">
          <rect
            x={plot.x}
            y={moonLine}
            width={plot.w}
            height={Math.max(0, plot.y + plot.h - moonLine)}
            fill={CLOSE_COLOR}
            fillOpacity={0.05}
          />
          <line
            x1={plot.x}
            x2={plot.x + plot.w}
            y1={moonLine}
            y2={moonLine}
            stroke="rgba(255,255,255,0.22)"
            strokeDasharray="3 4"
          />
          <g transform={`translate(${plot.x + 6} ${moonLine - 18})`}>
            <rect
              x={0}
              y={0}
              width={132}
              height={16}
              rx={4}
              fill="#1a1d26"
              fillOpacity={0.92}
              stroke="rgba(255,255,255,0.10)"
              strokeWidth={1}
            />
            <text
              x={8}
              y={8}
              dominantBaseline="central"
              fontSize={10}
              fill="#a3a8b8"
              className="font-mono"
            >
              1 LD · Moon&apos;s orbit
            </text>
          </g>
        </g>
      )}

      <g>
        {series.points.map((point, index) => {
          const radius = bubbleRadius(scales, point.size);
          const close = point.y < 1;
          return (
            <circle
              key={index}
              cx={x(point.x)}
              cy={yLeft(point.y)}
              r={radius}
              fill={close ? CLOSE_COLOR : FAR_COLOR}
              fillOpacity={close ? 0.68 : 0.22}
              stroke={close ? CLOSE_COLOR : FAR_COLOR}
              strokeOpacity={close ? 0.85 : 0.28}
              strokeWidth={0.6}
            />
          );
        })}
      </g>
    </g>
  );
});
