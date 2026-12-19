import { memo } from 'react';
import type { Series } from '../../../shared/types';
import { bubbleRadius, type Scales } from '../../utils/chartMath';

interface Props {
  series: Series;
  scales: Scales;
}

const CLOSE_COLOR = '#f43f5e'; // passes closer than the Moon: highlighted
const FAR_COLOR = '#38bdf8';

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
          <line
            x1={plot.x}
            x2={plot.x + plot.w}
            y1={moonLine}
            y2={moonLine}
            stroke="#f1f5f9"
            strokeOpacity={0.35}
            strokeDasharray="4 5"
          />
          <text x={plot.x + 6} y={moonLine - 5} fontSize={11} className="fill-muted">
            1 LD · the Moon&apos;s distance
          </text>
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
              fillOpacity={close ? 0.72 : 0.24}
              stroke={close ? CLOSE_COLOR : '#7dd3fc'}
              strokeOpacity={close ? 0.85 : 0.22}
              strokeWidth={0.6}
            />
          );
        })}
      </g>
    </g>
  );
});
