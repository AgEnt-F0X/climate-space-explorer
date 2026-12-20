import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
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
    <section aria-label="Ask this chart" className="border border-white/15 bg-black/70 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="telemetry-eyebrow">Ask this chart</h3>
        {answer &&
          (status === 'enhancing' ? (
            <Badge tone="accent" className="animate-pulse">◌ Enhancing</Badge>
          ) : source === 'ai' ? (
            <Badge tone="ok">● AI · Gemini</Badge>
          ) : (
            <Badge tone="solar">○ Work in progress</Badge>
          ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-2.5 flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={200}
          placeholder={masked ? `Ask about ${windowEnd} or earlier…` : 'Ask a question about this dataset…'}
          aria-label="Ask a question about this chart"
          className="min-w-0 flex-1 border border-white/20 bg-black px-3 py-2 text-xs text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent"
        />
        <button
          type="submit"
          disabled={draft.trim().length === 0}
          aria-label="Submit question"
          className="inline-flex shrink-0 items-center justify-center bg-accent p-2 text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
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
            className="border border-white/15 bg-black/80 px-2.5 py-1 text-left font-mono text-[10px] text-muted transition-colors hover:border-accent/60 hover:text-accent"
          >
            {chip}
          </button>
        ))}
      </div>

      {answer && (
        <div role="status" className="mt-3 border border-accent/35 bg-accent/5 px-3 py-2.5 text-xs leading-5 text-ink">
          {answer}
        </div>
      )}
    </section>
  );
}
