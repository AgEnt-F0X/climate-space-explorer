import { useState } from 'react';
import { BookOpen, ChevronDown, ExternalLink } from 'lucide-react';
import type { SourceRef } from '../../../shared/types';
import { GLOSSARY } from '../../data/curated';

interface Props {
  sources: SourceRef[];
  glossaryKeys: string[];
}

export function SourceDrawer({ sources, glossaryKeys }: Props) {
  const [open, setOpen] = useState(false);

  const keys = Array.from(new Set([...glossaryKeys, 'R2']));
  const entries = keys
    .map((key) => ({ key, entry: GLOSSARY[key] }))
    .filter((item): item is { key: string; entry: { term: string; plain: string } } => Boolean(item.entry));

  return (
    <section className="rounded-xl border border-line bg-canvas/60">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted transition-colors hover:text-ink"
      >
        <span className="flex items-center gap-1.5">
          <BookOpen size={13} className="text-accent" aria-hidden="true" />
          Sources &amp; Jargon
        </span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="space-y-3 border-t border-line px-3 py-3 text-xs">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Plain-English units</p>
            <dl className="mt-1.5 space-y-1.5">
              {entries.map(({ key, entry }) => (
                <div key={key}>
                  <dt className="inline font-semibold text-ink">{entry.term}: </dt>
                  <dd className="inline text-muted">{entry.plain}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Primary data sources</p>
            <ul className="mt-1.5 space-y-1.5">
              {sources.map((source) => (
                <li key={source.id}>
                  {source.url ? (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent transition-colors hover:text-accent-deep"
                    >
                      {source.label}
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  ) : (
                    // Uploaded files have no public URL, so they are shown as plain text.
                    <span className="font-medium text-ink">{source.label}</span>
                  )}
                  {source.note && <p className="text-[11px] text-muted/80">{source.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
