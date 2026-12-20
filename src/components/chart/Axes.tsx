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

const TICK_FONT = 11;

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
      {yTicks.map((tick) => {
        const py = yLeft(tick);
        const onBaseline = Math.abs(py - bottom) < 2;
        return (
          <g key={`y-${tick}`}>
            {!onBaseline && (
              <line
                x1={plot.x}
                x2={plot.x + plot.w}
                y1={py}
                y2={py}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="2 4"
              />
            )}
            <text
              x={plot.x - 10}
              y={py}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={compact ? 10 : TICK_FONT}
              fill="#8a92a4"
              className="font-mono tabular-nums"
            >
              {formatY(tick)}
            </text>
          </g>
        );
      })}

      {xTicks.map((tick) => (
        <text
          key={`x-${tick}`}
          x={x(tick)}
          y={bottom + (compact ? 15 : 19)}
          textAnchor="middle"
          fontSize={compact ? 10 : TICK_FONT}
          fill="#8a92a4"
          className="font-mono tabular-nums"
        >
          {formatX(tick)}
        </text>
      ))}

      {/* Spine-free horizontal baseline only */}
      <line x1={plot.x} x2={plot.x + plot.w} y1={bottom} y2={bottom} stroke="rgba(255,255,255,0.10)" />

      {!compact && (
        <>
          <text x={plot.x} y={plot.y - 32} fontSize={11} fill="#9ca3b5" className="font-mono">
            {leftLabel}
          </text>
          <text x={plot.x + plot.w} y={height - 4} textAnchor="end" fontSize={11} fill="#8a92a4" className="font-mono">
            {xLabel}
          </text>
        </>
      )}

      {yRight &&
        yRight.ticks(compact ? 3 : 5).map((tick) => (
          <text
            key={`yr-${tick}`}
            x={plot.x + plot.w + 10}
            y={yRight(tick)}
            textAnchor="start"
            dominantBaseline="middle"
            fontSize={compact ? 10 : TICK_FONT}
            fill="#e5a94c"
            className="font-mono tabular-nums"
          >
            {yRight.tickFormat(compact ? 3 : 5, undefined)(tick)}
          </text>
        ))}
      {!compact && yRight && rightLabel && (
        <text x={plot.x + plot.w} y={plot.y - 32} textAnchor="end" fontSize={11} fill="#e5a94c" className="font-mono">
          {rightLabel}
        </text>
      )}
    </g>
  );
});
