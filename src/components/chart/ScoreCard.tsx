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
      `You had the right direction, but the real shift was steeper than expected — your guess ran lower by an average of ${formatValue(Math.abs(result.meanError), unit)}.`,
    );
  } else if (result.bias === 'overestimated') {
    parts.push(
      `You matched the upward direction, though reality stayed more moderate — your guess ran higher by an average of ${formatValue(Math.abs(result.meanError), unit)}.`,
    );
  } else {
    parts.push(
      `Solid call — your level stayed close to reality, with the widest miss in ${gapYear} (${formatValue(result.largestGap.gap, unit)}).`,
    );
  }

  if (shortSketch) {
    parts.push(
      'Short sketch: you drew across less than a quarter of the hidden years, so the rest was flat-extended — try sketching all the way across next time.',
    );
  }

  return parts.join(' ');
}

export function ScoreCard({ result, shortSketch, unit, onReset }: Props) {
  const bias = BIAS_META[result.bias];
  const gapYear = Math.round(result.largestGap.x);

  const barColor =
    result.score >= 75 ? '#34d399' : result.score >= 50 ? 'var(--accent-primary)' : '#f59e0b';

  return (
    <div
      role="region"
      aria-label="Draw It First score card"
      className="mt-3 rounded-xl border border-[var(--accent-primary)]/30 bg-[#080f1e]/95 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-xs font-medium tracking-wide text-muted uppercase">
            Data Intuition Score
          </span>
          <span
            className={`font-mono text-lg font-semibold tabular-nums ${
              result.score >= 75 ? 'text-ok' : result.score >= 50 ? 'text-[var(--accent-primary)]' : 'text-solar'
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-raised/80 px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:bg-raised"
        >
          <RotateCcw size={12} aria-hidden="true" />
          Draw Again
        </button>
      </div>

      {/* Gauge bar */}
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-raised/80" aria-hidden="true">
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${Math.max(4, Math.min(100, result.score))}%`, background: barColor }}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted">
        <span>
          Largest gap:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {gapYear} ({formatValue(result.largestGap.gap, unit)})
          </strong>
        </span>
        <span>
          Your slope:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {formatChange(result.userSlopePerDecade, unit)}/dec
          </strong>
        </span>
        <span>
          Actual:{' '}
          <strong className="font-semibold text-ink tabular-nums">
            {formatChange(result.actualSlopePerDecade, unit)}/dec
          </strong>
        </span>
      </div>

      <p className="mt-2 text-xs leading-5 text-muted">{coachingNote(result, shortSketch, unit)}</p>
    </div>
  );
}
