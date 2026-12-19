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
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 border border-accent/40 bg-black/80 px-2.5 py-1 font-mono text-[10px] leading-4 text-muted"
    >
      <PencilLine size={11} className="shrink-0 text-accent" aria-hidden="true" />
      <span>{cutoff === null ? 'Guess what comes next?' : `Guess after ${cutoff}?`}</span>
      <button
        type="button"
        onClick={onTry}
        className="font-semibold text-accent uppercase tracking-wider transition-colors hover:text-ink"
      >
        Draw It First →
      </button>
      <button
        type="button"
        aria-label="Dismiss tip"
        title="Dismiss"
        onClick={onDismiss}
        className="ml-0.5 p-0.5 text-muted transition-colors hover:text-ink"
      >
        <X size={11} aria-hidden="true" />
      </button>
    </div>
  );
}
