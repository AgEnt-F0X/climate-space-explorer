import { PencilLine, X } from 'lucide-react';

interface Props {
  /** Last visible year before the hidden zone; null when the x axis is not a year. */
  cutoff: number | null;
  onTry: () => void;
  onDismiss: () => void;
}

/**
 * First-visit tip above the chart. It lives in the reserved status line, so showing or hiding it
 * never moves the chart.
 */
export function CoachLine({ cutoff, onTry, onDismiss }: Props) {
  return (
    <div role="note" aria-label="Tip" className="flex min-h-5 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-5 text-muted">
      <PencilLine size={13} className="shrink-0 text-accent" aria-hidden="true" />
      <span>{cutoff === null ? 'Think you know what comes next?' : `Think you know what happened after ${cutoff}?`}</span>
      <button
        type="button"
        onClick={onTry}
        className="rounded font-semibold text-accent transition-colors hover:text-accent-deep"
      >
        Try Draw It First →
      </button>
      <button
        type="button"
        aria-label="Dismiss tip"
        title="Dismiss"
        onClick={onDismiss}
        className="-my-1 ml-auto rounded p-1 text-muted transition-colors hover:bg-raised hover:text-ink"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
