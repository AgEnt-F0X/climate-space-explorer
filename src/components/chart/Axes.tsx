import { memo } from 'react';
import type { Scales } from '../../utils/chartMath';

interface Props {
  scales: Scales;
  leftLabel: string;
  rightLabel?: string;
  /** x-axis caption: "Year" for time series, "Row number" for uploaded files without a time column. */
  xLabel?: string;
  /** Tighter 3-tick axes for the 132px Observatory dock preview. */
  compact?: boolean;
}

const TICK_FONT = 10.5;

/**
 * Hairline grid, monospace ticks and axis labels. Memoized: only re-renders when scales change.
 */
export const Axes = memo(function Axes({ scales, leftLabel, rightLabel, xLabel = 'Year', compact = false }: Props) {
  const { plot, x, yLeft, yRight, height } = scales;
  const xTicks = x.ticks(compact ? Math.max(3, Math.floor(plot.w / 140)) : Math.max(3, Math.floor(plot.w / 110)));
  const yTicks = yLeft.ticks(compact ? 3 : 5);
  const bottom = plot.y + plot.h;
  const formatY = yLeft.tickFormat(compact ? 3 : 5, undefined);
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
            stroke="#ffffff"
            strokeOpacity={compact ? 0.06 : 0.08}
          />
          <text
            x={plot.x - 6}
            y={yLeft(tick)}
            textAnchor="end"
            dominantBaseline="middle"
            fontSize={compact ? 9.5 : TICK_FONT}
            fill="#64748b"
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
          y={bottom + (compact ? 14 : 18)}
          textAnchor="middle"
          fontSize={compact ? 9.5 : TICK_FONT}
          fill="#64748b"
          className="font-mono"
        >
          {formatX(tick)}
        </text>
      ))}

      {/* Hairline axis lines */}
      <line x1={plot.x} x2={plot.x + plot.w} y1={bottom} y2={bottom} stroke="rgba(255,255,255,0.18)" />
      <line x1={plot.x} x2={plot.x} y1={plot.y - (compact ? 0 : 6)} y2={bottom} stroke="rgba(255,255,255,0.18)" />

      {!compact && (
        <>
          <text x={plot.x} y={plot.y - 32} fontSize={10} fill="#94a3b8" className="font-mono uppercase tracking-wider">
            {leftLabel}
          </text>
          <text x={plot.x + plot.w} y={height - 4} textAnchor="end" fontSize={10} fill="#64748b" className="font-mono uppercase tracking-wider">
            {xLabel}
          </text>
        </>
      )}

      {yRight &&
        yRight.ticks(compact ? 3 : 5).map((tick) => (
          <text
            key={`yr-${tick}`}
            x={plot.x + plot.w + 6}
            y={yRight(tick)}
            textAnchor="start"
            dominantBaseline="middle"
            fontSize={compact ? 9.5 : TICK_FONT}
            className="fill-solar font-mono"
          >
            {yRight.tickFormat(compact ? 3 : 5, undefined)(tick)}
          </text>
        ))}
      {!compact && yRight && rightLabel && (
        <text x={plot.x + plot.w} y={plot.y - 32} textAnchor="end" fontSize={10} className="fill-solar font-mono uppercase tracking-wider">
          {rightLabel}
        </text>
      )}
    </g>
  );
});
