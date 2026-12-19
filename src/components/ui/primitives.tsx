import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'solar' | 'coral' | 'ok';

const TONE: Record<BadgeTone, string> = {
  neutral: 'border-white/20 bg-white/5 text-muted',
  accent: 'border-accent/45 bg-accent/10 text-accent',
  solar: 'border-solar/45 bg-solar/10 text-solar',
  coral: 'border-coral/45 bg-coral/10 text-coral',
  ok: 'border-ok/45 bg-ok/10 text-ok',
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
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-medium leading-4 tracking-wider uppercase ${TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  dense?: boolean;
  className?: string;
}

/** Crisp hairline segmented toggle. */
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
      className={`inline-flex max-w-full items-center gap-0.5 overflow-x-auto border border-white/15 bg-black/75 ${dense ? 'p-0.5' : 'p-1'} ${className}`}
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
            className={`whitespace-nowrap font-mono uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              size === 'sm' ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
            } ${
              selected
                ? 'bg-white text-black font-semibold'
                : 'text-muted hover:bg-white/10 hover:text-ink'
            }`}
          >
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
      className={`inline-flex items-center gap-2 border px-2.5 py-1 font-mono text-[10px] tracking-wider uppercase transition-colors ${
        checked
          ? 'border-solar/60 bg-solar/15 text-solar'
          : 'border-white/15 bg-black/70 text-muted hover:border-white/30 hover:text-ink'
      }`}
    >
      <span
        className={`inline-block h-1.5 w-1.5 rounded-full ${checked ? 'bg-solar shadow-[0_0_8px_#f59e0b]' : 'bg-white/30'}`}
        aria-hidden="true"
      />
      {label}
    </button>
  );
}
