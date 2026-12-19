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

  return (
    <div
      role="region"
      aria-label="Draw It First score card"
      className="mt-3 rounded-xl border border-line-strong/80 bg-raised/80 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink">
            Data Intuition Score:{' '}
            <span
              className={
                result.score >= 75
                  ? 'text-ok'
                  : result.score >= 50
                    ? 'text-accent'
                    : 'text-solar'
              }
            >
              {result.score}%
            </span>
          </span>
          <Badge tone={scoreTone(result.score)}>{bias.label}</Badge>
          {shortSketch && <Badge tone="solar">Short sketch</Badge>}
        </div>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-surface"
        >
          <RotateCcw size={12} aria-hidden="true" />
          Draw Again
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>
          Largest gap:{' '}
          <strong className="font-semibold text-ink">
            {gapYear} ({formatValue(result.largestGap.gap, unit)})
          </strong>
        </span>
        <span>
          Your slope:{' '}
          <strong className="font-semibold text-ink">
            {formatChange(result.userSlopePerDecade, unit)}/decade
          </strong>
        </span>
        <span>
          Actual slope:{' '}
          <strong className="font-semibold text-ink">
            {formatChange(result.actualSlopePerDecade, unit)}/decade
          </strong>
        </span>
      </div>

      <p className="mt-1.5 text-xs leading-5 text-muted">{coachingNote(result, shortSketch, unit)}</p>
    </div>
  );
}
