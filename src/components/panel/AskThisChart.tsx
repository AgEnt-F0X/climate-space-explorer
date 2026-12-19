import { useState, type FormEvent } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { Badge } from '../ui/primitives';
import type { ExplainerSource, ExplainerStatus } from '../../hooks/useExplainer';

interface Props {
  chips: readonly [string, string];
  answer: string | null;
  status: ExplainerStatus;
  source: ExplainerSource;
  masked: boolean;
  windowEnd: number;
  onAsk: (question: string) => void;
}

export function AskThisChart({ chips, answer, status, source, masked, windowEnd, onAsk }: Props) {
  const [draft, setDraft] = useState('');

  const submit = (question: string) => {
    const clean = question.trim();
    if (!clean) return;
    onAsk(clean);
    setDraft('');
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit(draft);
  };

  return (
    <section aria-label="Ask this chart" className="rounded-xl border border-line bg-canvas/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <MessageSquare size={13} className="text-accent" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Ask this chart</h3>
        </div>
        {answer && (
          status === 'enhancing' ? (
            <Badge tone="accent" className="animate-pulse">AI enhancing…</Badge>
          ) : source === 'ai' ? (
            <Badge tone="ok">AI · Gemini</Badge>
          ) : (
            <Badge tone="neutral">Offline template</Badge>
          )
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submit(chip)}
            className="rounded-full border border-line-strong/80 bg-surface px-2.5 py-1 text-left text-[11px] font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent"
          >
            {chip}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-2 flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={200}
          placeholder={
            masked
              ? `Ask about ${windowEnd} or earlier…`
              : 'Ask a question about this dataset…'
          }
          aria-label="Ask a question about this chart"
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-muted/70 focus:border-accent"
        />
        <button
          type="submit"
          disabled={draft.trim().length === 0}
          aria-label="Submit question"
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-accent p-1.5 text-canvas transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Send size={14} aria-hidden="true" />
        </button>
      </form>

      {answer && (
        <div
          role="status"
          className="mt-2 rounded-lg border border-accent/30 bg-surface px-2.5 py-2 text-xs leading-5 text-ink"
        >
          {answer}
        </div>
      )}
    </section>
  );
}
