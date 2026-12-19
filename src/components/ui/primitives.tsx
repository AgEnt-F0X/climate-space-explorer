import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'solar' | 'coral' | 'ok';

const TONE: Record<BadgeTone, string> = {
  neutral: 'border-line bg-raised/70 text-muted',
  accent: 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]',
  solar: 'border-solar/40 bg-solar/10 text-solar',
  coral: 'border-coral/40 bg-coral/10 text-coral',
  ok: 'border-ok/40 bg-ok/10 text-ok',
};

export function Badge({
  tone = 'neutral',
  children,
  className = '',
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  /** Optional tooltip explaining the badge. */
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium leading-4 tracking-wide ${TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  /** Halves the inner padding (2px instead of 4px) for the compact phone strip. */
  dense?: boolean;
  className?: string;
}

/** Segmented toggle. The selected option glows softly with the active theme accent. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  size = 'md',
  dense = false,
  className = '',
}: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-[#060b16]/90 ${dense ? 'p-0.5' : 'p-1'} ${className}`}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            disabled={option.disabled}
            title={option.disabled ? 'Arrives in a later build' : option.hint}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'
            } ${
              selected
                ? 'bg-[var(--accent-primary)] text-[#04070e] font-semibold shadow-[0_0_16px_-4px_var(--accent-primary)]'
                : 'text-muted hover:bg-raised/80 hover:text-ink'
            }`}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export function Toggle({ checked, onChange, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        checked
          ? 'border-solar/45 bg-solar/10 text-ink'
          : 'border-line bg-[#060b16]/90 text-muted hover:bg-raised hover:text-ink'
      }`}
    >
      <span
        className={`relative inline-block h-4 w-7 shrink-0 rounded-full transition-colors ${checked ? 'bg-solar' : 'bg-line-strong'}`}
      >
        <span
          className={`absolute top-0.5 left-0 h-3 w-3 rounded-full bg-ink transition-transform duration-150 ${checked ? 'translate-x-3.5' : 'translate-x-0.5'}`}
        />
      </span>
      {label}
    </button>
  );
}
