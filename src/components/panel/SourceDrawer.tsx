import { useState } from 'react';
import { BookOpen, ChevronDown, ExternalLink } from 'lucide-react';
import type { SourceRef } from '../../../shared/types';
import { GLOSSARY } from '../../data/curated';

interface Props {
  sources: SourceRef[];
  glossaryKeys: string[];
  defaultOpen?: boolean;
}

export function SourceDrawer({ sources, glossaryKeys, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);

  const keys = Array.from(new Set([...glossaryKeys, 'R2']));
  const entries = keys
    .map((key) => ({ key, entry: GLOSSARY[key] }))
    .filter((item): item is { key: string; entry: { term: string; plain: string } } => Boolean(item.entry));

  return (
    <section className="border border-white/15 bg-black/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/5"
      >
        <span className="telemetry-eyebrow flex items-center gap-1.5">
          <BookOpen size={12} className="text-accent" aria-hidden="true" />
          Sources &amp; Glossary
        </span>
        <ChevronDown
          size={14}
          className={`text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="space-y-3 border-t border-white/10 px-3.5 py-3 text-xs">
          <div>
            <p className="telemetry-eyebrow">Primary data sources</p>
            <ul className="mt-2 space-y-2">
              {sources.map((source) => (
                <li key={source.id}>
                  {source.url ? (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent transition-colors hover:text-ink"
                    >
                      {source.label}
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="font-medium text-ink">{source.label}</span>
                  )}
                  {source.note && <p className="mt-0.5 text-[11px] text-muted">{source.note}</p>}
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-white/10 pt-3">
            <p className="telemetry-eyebrow">Plain-English units</p>
            <dl className="mt-2 space-y-2">
              {entries.map(({ key, entry }) => (
                <div key={key}>
                  <dt className="inline font-mono text-[11px] font-semibold text-ink">{entry.term}: </dt>
                  <dd className="inline text-muted">{entry.plain}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </section>
  );
}
