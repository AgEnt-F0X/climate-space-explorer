import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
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
    <section aria-label="Ask this chart" className="rounded-2xl border border-line bg-raised/85 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="caption-label text-subtle">Ask this chart</h3>
        {answer && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status === 'enhancing'
                  ? 'bg-accent animate-pulse'
                  : source === 'ai'
                    ? 'bg-ok'
                    : 'bg-solar'
              }`}
              aria-hidden="true"
            />
            {status === 'enhancing' ? 'Enhancing' : source === 'ai' ? 'AI · Gemini' : 'Work in progress'}
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-2.5 flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={200}
          placeholder={masked ? `Ask about ${windowEnd} or earlier…` : 'Ask a question about this dataset…'}
          aria-label="Ask a question about this chart"
          className="min-w-0 flex-1 rounded-xl border border-line bg-canvas/80 px-3 py-2 text-xs text-ink outline-none transition-colors placeholder:text-subtle focus:border-line-strong"
        />
        <button
          type="submit"
          disabled={draft.trim().length === 0}
          aria-label="Submit question"
          className="obs-btn-primary inline-flex shrink-0 items-center justify-center p-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={14} aria-hidden="true" />
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submit(chip)}
            className="rounded-full border border-line bg-white/[0.04] px-3 py-1 text-left font-mono text-[11px] text-muted transition-colors hover:border-line-strong hover:bg-white/[0.08] hover:text-ink"
          >
            {chip}
          </button>
        ))}
      </div>

      {answer && (
        <div role="status" className="mt-3 rounded-xl border border-line-strong bg-canvas/70 px-3.5 py-3 text-xs leading-5 text-ink">
          {answer}
        </div>
      )}
    </section>
  );
}
