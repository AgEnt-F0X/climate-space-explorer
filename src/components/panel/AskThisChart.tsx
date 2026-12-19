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
    <section
      aria-label="Ask this chart"
      className="rounded-xl border border-line bg-[#060b16]/85 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <MessageSquare size={13} className="text-[var(--accent-primary)]" aria-hidden="true" />
          <h3 className="telemetry-eyebrow">Ask this chart</h3>
        </div>
        {answer && (
          status === 'enhancing' ? (
            <Badge tone="accent" className="animate-pulse">◌ AI enhancing…</Badge>
          ) : source === 'ai' ? (
            <Badge tone="ok">● AI · Gemini</Badge>
          ) : (
            <Badge tone="solar">○ Offline template</Badge>
          )
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-2.5 flex items-center gap-1.5">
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
          className="min-w-0 flex-1 rounded-xl border border-line bg-[#0b1222] px-3 py-2 text-xs text-ink outline-none transition-shadow placeholder:text-muted/65 focus:border-[var(--accent-primary)]/70 focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent-primary)_18%,transparent)]"
        />
        <button
          type="submit"
          disabled={draft.trim().length === 0}
          aria-label="Submit question"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] p-2 text-[#04070e] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={14} aria-hidden="true" />
        </button>
      </form>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submit(chip)}
            className="rounded-full border border-line-strong/80 bg-[#0b1222]/90 px-2.5 py-1 text-left text-[11px] font-medium text-muted transition-colors hover:border-[var(--accent-primary)]/50 hover:text-[var(--accent-primary)]"
          >
            {chip}
          </button>
        ))}
      </div>

      {answer && (
        <div
          role="status"
          className="mt-2.5 rounded-xl border border-[var(--accent-primary)]/30 bg-[#0b1222]/95 px-3 py-2.5 text-xs leading-5 text-ink"
        >
          {answer}
        </div>
      )}
    </section>
  );
}
