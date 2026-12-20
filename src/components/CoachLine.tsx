import { PencilLine, X } from 'lucide-react';

interface Props {
  cutoff: number | null;
  onTry: () => void;
  onDismiss: () => void;
}

export function CoachLine({ cutoff, onTry, onDismiss }: Props) {
  return (
    <div
      role="note"
      aria-label="Tip"
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-xs text-muted"
    >
      <PencilLine size={12} className="shrink-0 text-accent" aria-hidden="true" />
      <span>{cutoff === null ? 'Guess what comes next?' : `Guess after ${cutoff}?`}</span>
      <button
        type="button"
        onClick={onTry}
        className="font-semibold text-accent transition-colors hover:text-ink"
      >
        Draw it first →
      </button>
      <button
        type="button"
        aria-label="Dismiss tip"
        title="Dismiss"
        onClick={onDismiss}
        className="ml-0.5 rounded p-0.5 text-muted transition-colors hover:text-ink"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  );
}
