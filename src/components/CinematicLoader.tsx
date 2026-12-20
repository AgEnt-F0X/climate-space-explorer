interface CinematicLoaderProps {
  leaving: boolean;
  progress: number;
}

function loadingMessage(progress: number): string {
  if (progress < 18) return 'Waking the interface';
  if (progress < 34) return 'Synchronizing the data';
  if (progress < 51) return 'Building the observatory';
  if (progress < 100) return 'Loading Earth, clouds, and stars';
  return 'Launch sequence ready';
}

export function CinematicLoader({ leaving, progress }: CinematicLoaderProps) {
  const value = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`fixed inset-0 z-[70] grid place-items-center overflow-hidden bg-[#03050a] px-6 text-white transition-opacity duration-500 ease-out motion-reduce:transition-none ${
        leaving ? 'opacity-0' : 'opacity-100'
      }`}
      role="status"
      aria-label="Preparing the Climate and Space observatory"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-80"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 42%, rgba(34,74,110,0.34), transparent 37%), radial-gradient(circle at 16% 18%, rgba(75,64,140,0.14), transparent 28%), radial-gradient(circle at 86% 78%, rgba(20,103,116,0.12), transparent 30%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 27%, #d7edff 0 1px, transparent 1.5px), radial-gradient(circle at 78% 24%, #d7edff 0 1px, transparent 1.5px), radial-gradient(circle at 72% 68%, #d7edff 0 1px, transparent 1.5px), radial-gradient(circle at 23% 76%, #d7edff 0 1px, transparent 1.5px)',
        }}
      />

      <div className="relative flex w-full max-w-lg flex-col items-center text-center">
        <div className="relative mb-9 flex size-28 items-center justify-center" aria-hidden="true">
          <div className="absolute inset-0 rounded-full border border-cyan-100/15" />
          <div
            className="absolute inset-3 rounded-full border border-dashed border-white/10 motion-safe:animate-spin"
            style={{ animationDuration: '24s' }}
          />
          <div className="size-9 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff5d5,#e6a845_62%,#653d1b)] shadow-[0_0_42px_rgba(255,195,102,0.38)]" />
          <span className="absolute right-5 top-6 size-1.5 rounded-full bg-cyan-100 shadow-[0_0_12px_rgba(165,243,252,0.9)] motion-safe:animate-pulse" />
        </div>

        <p className="font-mono text-[10px] font-medium tracking-[0.24em] text-cyan-100/70 sm:text-xs">
          CLIMATE × SPACE · OBSERVATORY
        </p>
        <h1 className="mt-4 text-3xl font-medium tracking-[-0.035em] text-white sm:text-4xl">
          Preparing the observatory
        </h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-slate-300/75">
          Calibrating Earth systems, climate records, and orbital data.
        </p>

        <div className="mt-12 w-full max-w-md text-left">
          <div className="mb-3 flex items-center justify-between gap-4">
            <p className="text-xs text-slate-300/80" aria-live="polite">
              {loadingMessage(value)}
            </p>
            <span className="font-mono text-sm font-medium text-cyan-50 tabular-nums">{value}%</span>
          </div>
          <div
            className="relative h-2 rounded-full bg-white/10"
            role="progressbar"
            aria-label="Site loading progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
            aria-valuetext={`${value}% loaded`}
          >
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan-300 via-sky-200 to-white transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{ width: `${value}%` }}
            />
            <span
              aria-hidden="true"
              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-white shadow-[0_0_14px_rgba(165,243,252,0.9)] transition-[left] duration-500 ease-out motion-reduce:transition-none"
              style={{ left: `${value}%` }}
            />
          </div>
          <div className="mt-3 flex justify-between font-mono text-[9px] tracking-[0.12em] text-slate-500">
            <span>INITIALIZING</span>
            <span>LAUNCH READY</span>
          </div>
        </div>
      </div>
    </div>
  );
}
