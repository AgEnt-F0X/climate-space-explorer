import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'solar' | 'coral' | 'ok';

const TONE: Record<BadgeTone, string> = {
  neutral: 'border-line bg-white/[0.04] text-muted',
  accent: 'border-line bg-white/[0.04] text-accent',
  solar: 'border-line bg-white/[0.04] text-solar',
  coral: 'border-line bg-white/[0.04] text-coral',
  ok: 'border-line bg-white/[0.04] text-ink',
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium leading-4 ${TONE[tone]} ${className}`}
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

/** Unslopped pill segmented control (rounded-full nested inside rounded-full). */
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
      className={`inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-line bg-white/[0.04] ${dense ? 'p-0.5' : 'p-1'} ${className}`}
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
            className={`whitespace-nowrap rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'
            } ${
              selected
                ? 'bg-[#fafafa] font-medium text-[#090a0d]'
                : 'font-medium text-muted hover:text-white'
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
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        checked
          ? 'border-line-strong bg-white/[0.08] text-ink'
          : 'border-line bg-white/[0.03] text-muted hover:border-line-strong hover:text-ink'
      }`}
    >
      <span
        className={`relative inline-block h-3.5 w-6 shrink-0 rounded-full transition-colors ${checked ? 'bg-solar' : 'bg-line-strong'}`}
      >
        <span
          className={`absolute top-0.5 left-0 h-2.5 w-2.5 rounded-full bg-white transition-transform duration-150 ${checked ? 'translate-x-3' : 'translate-x-0.5'}`}
        />
      </span>
      {label}
    </button>
  );
}
