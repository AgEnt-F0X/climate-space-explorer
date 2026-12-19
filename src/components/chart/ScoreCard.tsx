import { RotateCcw } from 'lucide-react';
import type { SketchResult } from '../../../shared/types';
import { formatChange, formatValue } from '../../utils/chartMath';
import { Badge, type BadgeTone } from '../ui/primitives';

interface Props {
  result: SketchResult;
  shortSketch: boolean;
  unit: string;
  onReset: () => void;
}

const BIAS_META: Record<SketchResult['bias'], { label: string; tone: BadgeTone }> = {
  underestimated: { label: 'Underestimated', tone: 'accent' },
  overestimated: { label: 'Overestimated', tone: 'solar' },
  accurate: { label: 'Well calibrated', tone: 'ok' },
};

function scoreTone(score: number): BadgeTone {
  if (score >= 75) return 'ok';
  if (score >= 50) return 'accent';
  return 'solar';
}

function coachingNote(result: SketchResult, shortSketch: boolean, unit: string): string {
  const gapYear = Math.round(result.largestGap.x);
  const parts: string[] = [];

  if (result.score >= 85) {
    parts.push('Spot-on intuition — your curve tracked both the scale and direction of the real series closely.');
  } else if (result.directionMatch === 0) {
    parts.push(
      `Your sketch leaned the opposite way (${formatChange(result.userSlopePerDecade, unit)}/decade vs. actual ${formatChange(result.actualSlopePerDecade, unit)}/decade).`,
    );
  } else if (result.bias === 'underestimated') {
    parts.push(
      `Right direction, steeper reality — your guess ran lower by an average of ${formatValue(Math.abs(result.meanError), unit)}.`,
    );
  } else if (result.bias === 'overestimated') {
    parts.push(
      `Right direction, milder reality — your guess ran higher by an average of ${formatValue(Math.abs(result.meanError), unit)}.`,
    );
  } else {
    parts.push(
      `Solid call — widest miss in ${gapYear} (${formatValue(result.largestGap.gap, unit)}).`,
    );
  }

  if (shortSketch) {
    parts.push('Short sketch: try dragging across more of the hidden years next time.');
  }

  return parts.join(' ');
}

export function ScoreCard({ result, shortSketch, unit, onReset }: Props) {
  const bias = BIAS_META[result.bias];
  const gapYear = Math.round(result.largestGap.x);
  const barColor = result.score >= 75 ? '#34d399' : result.score >= 50 ? '#38bdf8' : '#f59e0b';

  return (
    <div
      role="region"
      aria-label="Draw It First score card"
      className="mt-3 border border-white/15 bg-black/85 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="telemetry-eyebrow">Data Intuition Score</span>
          <span
            className={`font-mono text-lg font-semibold tabular-nums ${
              result.score >= 75 ? 'text-ok' : result.score >= 50 ? 'text-accent' : 'text-solar'
            }`}
          >
            {result.score}%
          </span>
          <Badge tone={scoreTone(result.score)}>{bias.label}</Badge>
          {shortSketch && <Badge tone="solar">Short sketch</Badge>}
        </div>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 border border-white/20 bg-black px-2.5 py-1 font-mono text-[10px] font-medium tracking-wider text-ink uppercase transition-colors hover:border-white/40 hover:bg-white/5"
        >
          <RotateCcw size={11} aria-hidden="true" />
          Draw Again
        </button>
      </div>

      <div className="mt-2 h-1 w-full overflow-hidden bg-white/10" aria-hidden="true">
        <div
          className="h-full transition-all duration-500 ease-out"
          style={{ width: `${Math.max(4, Math.min(100, result.score))}%`, background: barColor }}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-muted">
        <span>
          LARGEST GAP:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {gapYear} ({formatValue(result.largestGap.gap, unit)})
          </strong>
        </span>
        <span>
          YOUR SLOPE:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {formatChange(result.userSlopePerDecade, unit)}/dec
          </strong>
        </span>
        <span>
          ACTUAL:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {formatChange(result.actualSlopePerDecade, unit)}/dec
          </strong>
        </span>
      </div>

      <p className="mt-2 text-xs leading-5 text-muted">{coachingNote(result, shortSketch, unit)}</p>
    </div>
  );
}
