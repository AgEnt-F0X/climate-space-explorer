import { PencilLine, X } from 'lucide-react';

interface Props {
  /** Last visible year before the hidden zone; null when the x axis is not a year. */
  cutoff: number | null;
  onTry: () => void;
  onDismiss: () => void;
}

/**
 * First-visit tip in the Chart Stage context strip. Inline pill styling keeps layout height stable.
 */
export function CoachLine({ cutoff, onTry, onDismiss }: Props) {
  return (
    <div
      role="note"
      aria-label="Tip"
      className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/8 px-2.5 py-1 text-[11px] leading-4 text-muted"
    >
      <PencilLine size={12} className="shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
      <span>{cutoff === null ? 'Guess what comes next?' : `Guess what happened after ${cutoff}?`}</span>
      <button
        type="button"
        onClick={onTry}
        className="rounded font-mono font-semibold text-[var(--accent-primary)] transition-colors hover:text-ink"
      >
        Draw It First →
      </button>
      <button
        type="button"
        aria-label="Dismiss tip"
        title="Dismiss"
        onClick={onDismiss}
        className="ml-0.5 rounded-full p-0.5 text-muted transition-colors hover:bg-raised hover:text-ink"
      >
        <X size={11} aria-hidden="true" />
      </button>
    </div>
  );
}
