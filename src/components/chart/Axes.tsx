import { memo } from 'react';
import type { Scales } from '../../utils/chartMath';

interface Props {
  scales: Scales;
  leftLabel: string;
  rightLabel?: string;
  /** x-axis caption: "Year" for time series, "Row number" for uploaded files without a time column. */
  xLabel?: string;
}

const TICK_FONT = 11;

/**
 * Grid, ticks and axis labels. Memoized: it only re-renders when the scales change.
 * Gridlines sit at stroke-opacity 0.12 so they guide the eye without cluttering the chart.
 */
export const Axes = memo(function Axes({ scales, leftLabel, rightLabel, xLabel = 'Year' }: Props) {
  const { plot, x, yLeft, yRight, height } = scales;
  const xTicks = x.ticks(Math.max(3, Math.floor(plot.w / 110)));
  const yTicks = yLeft.ticks(5);
  const bottom = plot.y + plot.h;
  const formatY = yLeft.tickFormat(5, undefined);
  // Years must read "1950", not "1,950": bypass the thousands separator d3 adds by default.
  const formatX = (tick: number) => String(tick);

  return (
    <g>
      {yTicks.map((tick) => (
        <g key={`y-${tick}`}>
          <line
            x1={plot.x}
            x2={plot.x + plot.w}
            y1={yLeft(tick)}
            y2={yLeft(tick)}
            stroke="#94b3ff"
            strokeOpacity={0.09}
          />
          <text
            x={plot.x - 8}
            y={yLeft(tick)}
            textAnchor="end"
            dominantBaseline="middle"
            fontSize={TICK_FONT}
            fill="#7e8da8"
            className="font-mono"
          >
            {formatY(tick)}
          </text>
        </g>
      ))}

      {xTicks.map((tick) => (
        <text
          key={`x-${tick}`}
          x={x(tick)}
          y={bottom + 18}
          textAnchor="middle"
          fontSize={TICK_FONT}
          fill="#7e8da8"
          className="font-mono"
        >
          {formatX(tick)}
        </text>
      ))}

      {/* Axis lines */}
      <line x1={plot.x} x2={plot.x + plot.w} y1={bottom} y2={bottom} stroke="rgba(148,179,255,0.22)" />
      <line x1={plot.x} x2={plot.x} y1={plot.y - 6} y2={bottom} stroke="rgba(148,179,255,0.22)" />

      <text x={plot.x} y={plot.y - 32} fontSize={10} fill="#8a99b5" className="font-mono uppercase tracking-wider">
        {leftLabel}
      </text>
      <text x={plot.x + plot.w} y={height - 4} textAnchor="end" fontSize={10} fill="#7e8da8" className="font-mono uppercase tracking-wider">
        {xLabel}
      </text>

      {yRight &&
        yRight.ticks(5).map((tick) => (
          <text
            key={`yr-${tick}`}
            x={plot.x + plot.w + 8}
            y={yRight(tick)}
            textAnchor="start"
            dominantBaseline="middle"
            fontSize={TICK_FONT}
            className="fill-solar font-mono"
          >
            {yRight.tickFormat(5, undefined)(tick)}
          </text>
        ))}
      {yRight && rightLabel && (
        <text x={plot.x + plot.w} y={plot.y - 32} textAnchor="end" fontSize={10} className="fill-solar font-mono uppercase tracking-wider">
          {rightLabel}
        </text>
      )}
    </g>
  );
});
