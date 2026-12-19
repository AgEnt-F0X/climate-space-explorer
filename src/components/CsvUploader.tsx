import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react';
import { FileSpreadsheet, Loader2, TriangleAlert, Upload, X } from 'lucide-react';
import type { ParsedCsv } from '../datasets/csvDataset';
import type { CsvImportError } from '../datasets/csvImport';
import { Badge } from './ui/primitives';

export interface CsvColumnOption {
  value: string;
  /** Plain-English label. */
  label: string;
  /** Original header, when it differs from the label. */
  raw?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the cleaned table after a successful import. */
  onLoaded: (csv: ParsedCsv) => void;
  /** Summary of the file that is already loaded, if any. */
  loaded: {
    fileName: string;
    rows: number;
    numericHeaders: string[];
    cleanedCount: number;
    notices: string[];
  } | null;
  columns: CsvColumnOption[];
  activeHeader: string;
  onActiveHeader: (header: string) => void;
}

const isCsvImportError = (error: unknown): error is CsvImportError =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'CsvImportError';

/** Native select: scrolls by itself, which keeps 50+ columns usable. The caller sets the max width. */
export function YColumnSelect({
  columns,
  value,
  onChange,
  ariaLabel = 'Y column',
  className = '',
}: {
  columns: CsvColumnOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`min-w-0 rounded-xl border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink outline-none transition-colors focus:border-accent/60 ${className}`}
    >
      {columns.map((column) => (
        <option key={column.value} value={column.value}>
          {column.label}
          {column.raw && column.raw !== column.label ? ` (${column.raw})` : ''}
        </option>
      ))}
    </select>
  );
}

/**
 * Dropzone dialog: drag-and-drop, file picker, one-click sample, a clear error alert with a
 * recovery hint, and the Y-column selector once a file is loaded.
 */
export function CsvUploader({ open, onClose, onLoaded, loaded, columns, activeHeader, onActiveHeader }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<{ message: string; hint: string } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Focus the dialog on open, hand focus back on close, and close on Escape / background click.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setInfo(null);
    setDragging(false);
  }, [open]);

  if (!open) return null;

  const finish = async (run: () => Promise<ParsedCsv>) => {
    setError(null);
    setInfo(null);
    setReading(true);
    try {
      onLoaded(await run());
    } catch (cause) {
      setError(
        isCsvImportError(cause)
          ? { message: cause.message, hint: cause.hint }
          : { message: 'This file could not be read as a CSV.', hint: 'Try re-exporting it as a plain-text CSV.' },
      );
    } finally {
      setReading(false);
    }
  };

  const handleFile = (file: File | undefined, more: boolean) => {
    if (!file) return;
    if (more) setInfo('Only the first file was used.');
    void finish(async () => {
      const { importCsvFile } = await import('../datasets/csvImport');
      return importCsvFile(file);
    });
  };

  const loadSample = () =>
    void finish(async () => {
      const [{ parseCsvText }, { default: sampleText }] = await Promise.all([
        import('../datasets/csvImport'),
        import('../data/sample-messy.csv?raw'),
      ]);
      return parseCsvText(sampleText, 'sample-messy.csv');
    });

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const { files } = event.dataTransfer;
    handleFile(files?.[0], (files?.length ?? 0) > 1);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    handleFile(event.target.files?.[0] ?? undefined, false);
    event.target.value = '';
  };

  const onZoneKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      inputRef.current?.click();
    }
  };

  // Minimal focus trap: Tab and Shift+Tab cycle inside the dialog while it is open.
  const onDialogKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]):not([tabindex="-1"]), [href], select:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#04070e]/85" aria-hidden="true" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="csv-upload-title"
        tabIndex={-1}
        onKeyDown={onDialogKey}
        className="glass-panel relative w-full max-w-lg rounded-2xl p-5 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="csv-upload-title" className="font-display text-lg font-bold text-ink">
              Upload CSV
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-muted">
              Your file is parsed and cleaned in this browser. Nothing is sent anywhere.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mr-1 -mt-1 rounded-md p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-coral/40 bg-coral/10 px-3 py-2.5"
          >
            <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-coral" />
            <div className="min-w-0 text-xs leading-5">
              <p className="font-semibold text-ink">{error.message}</p>
              <p className="mt-0.5 text-muted">{error.hint}</p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-1.5 font-semibold text-accent transition-colors hover:text-accent-deep"
              >
                Choose a different file
              </button>
            </div>
          </div>
        )}

        {info && (
          <p role="status" className="mt-4 text-xs text-muted">
            {info}
          </p>
        )}

        <div
          role="button"
          tabIndex={0}
          aria-label="Drop a CSV file here, or press Enter to choose a file"
          aria-disabled={reading}
          onClick={() => !reading && inputRef.current?.click()}
          onKeyDown={onZoneKey}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mt-4 flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors ${
            dragging
              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 shadow-[0_0_24px_-8px_var(--accent-primary)]'
              : 'border-line-strong bg-[#060b16]/80 hover:border-[var(--accent-primary)]/60 hover:bg-raised/40'
          } ${reading ? 'pointer-events-none opacity-60' : ''}`}
        >
          {reading ? (
            <Loader2 size={22} aria-hidden="true" className="animate-spin text-accent" />
          ) : (
            <Upload size={22} aria-hidden="true" className="text-accent" />
          )}
          <p className="text-sm font-medium text-ink">
            {reading ? 'Reading and cleaning your file…' : 'Drop a CSV file here'}
          </p>
          <p className="text-xs text-muted">
            or <span className="font-medium text-accent">browse files</span> · plain text · up to 5 MB
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={onPick}
        />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadSample}
            disabled={reading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-ok/50 bg-ok/10 px-3 py-2 text-sm font-semibold text-ok transition-colors hover:bg-ok/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            Load Sample Messy CSV
          </button>
          <p className="text-[11px] leading-4 text-muted">
            Cryptic headers, sentinel values (-999, N/A) and one stray text cell — cleans and translates in one click.
          </p>
        </div>

        {loaded && (
          <section aria-label="Loaded file" className="mt-4 rounded-xl border border-line bg-canvas/60 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="font-semibold text-ink">{loaded.fileName}</span>
              <span>
                · {loaded.rows} rows · {loaded.numericHeaders.length} numeric column{loaded.numericHeaders.length === 1 ? '' : 's'}
              </span>
            </div>
            {loaded.notices.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {loaded.notices.map((notice) => (
                  <Badge key={notice}>{notice}</Badge>
                ))}
              </div>
            )}
            {columns.length > 0 && (
              <label className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-medium text-muted">
                Y column
                <YColumnSelect columns={columns} value={activeHeader} onChange={onActiveHeader} className="min-w-0 flex-1" />
              </label>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
