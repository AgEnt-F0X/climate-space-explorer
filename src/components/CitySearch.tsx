import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';
import {
  SEARCH_DEBOUNCE_MS,
  formatPlaceName,
  isAbortError,
  isSearchableQuery,
  searchCities,
  type GeoPlace,
} from '../datasets/geocoding';
import { citySelectionFromPlace, DEFAULT_CITY, type CityLoadState, type CitySelection } from '../hooks/useDataset';

interface Props {
  value: CitySelection;
  onChange: (city: CitySelection) => void;
  /** Load state of the selected city; shows a spinner inside the field while fetching. */
  load: CityLoadState;
  className?: string;
  /** Tighter field for the phone control strip. */
  compact?: boolean;
}

type SearchState = 'idle' | 'searching' | 'done' | 'error';

/**
 * Keyboard-accessible city combobox (ArrowDown / ArrowUp / Enter / Escape) with a 300 ms
 * debounced Open-Meteo lookup. A miss shows a friendly inline line and leaves the chart untouched.
 */
export function CitySearch({ value, onChange, load, className = '', compact = false }: Props) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<number | undefined>(undefined);
  const suppressBlur = useRef(false);
  // Read at call time so a delayed close never restores a stale label.
  const labelRef = useRef(formatPlaceName(value));

  const currentLabel = formatPlaceName(value);
  labelRef.current = currentLabel;
  const [text, setText] = useState(currentLabel);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [searchState, setSearchState] = useState<SearchState>('idle');
  const [activeIndex, setActiveIndex] = useState(-1);

  // Only text that differs from the selected city's label is treated as a query, so merely
  // focusing the field never fires a request.
  const query = editing && text.trim() !== currentLabel ? text : '';

  useEffect(() => {
    setText(currentLabel);
    setEditing(false);
    setOpen(false);
  }, [value, currentLabel]);

  useEffect(() => {
    if (!open || !isSearchableQuery(query)) {
      setResults([]);
      setSearchState('idle');
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setSearchState('searching');
    const timer = setTimeout(() => {
      searchCities(query, controller.signal).then(
        (places) => {
          if (controller.signal.aborted) return;
          setResults(places);
          setSearchState('done');
          setActiveIndex(places.length > 0 ? 0 : -1);
        },
        (error: unknown) => {
          if (controller.signal.aborted || isAbortError(error)) return;
          setResults([]);
          setSearchState('error');
          setActiveIndex(-1);
        },
      );
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, listId, open]);

  useEffect(() => () => window.clearTimeout(blurTimer.current), []);

  const close = (restoreText: boolean) => {
    setOpen(false);
    if (restoreText) {
      setText(labelRef.current);
      setEditing(false);
    }
  };

  const select = (place: GeoPlace) => {
    // Blur without triggering the delayed restore: the new selection's label arrives via `value`.
    suppressBlur.current = true;
    inputRef.current?.blur();
    suppressBlur.current = false;
    window.clearTimeout(blurTimer.current);
    close(false);
    onChange(citySelectionFromPlace(place));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, Math.max(0, results.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const picked = open && activeIndex >= 0 ? results[activeIndex] : undefined;
      if (picked) select(picked);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  const reset = () => {
    window.clearTimeout(blurTimer.current);
    close(false);
    onChange(DEFAULT_CITY);
  };

  const showClear = value.key !== DEFAULT_CITY.key;
  const busy = load.status === 'loading';
  const trimmed = text.trim();
  // Room for the spinner and the clear button together, so text never runs under them.
  const rightPad = busy && showClear ? 'pr-11' : 'pr-9';

  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search
        size={14}
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted ${compact ? 'left-2' : 'left-2.5'}`}
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Search for a city"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-busy={searchState === 'searching' || busy}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder="Search any city…"
        onChange={(event) => {
          setText(event.target.value);
          setEditing(true);
          setOpen(true);
        }}
        onFocus={(event) => {
          setEditing(true);
          event.target.select();
        }}
        onBlur={() => {
          if (suppressBlur.current) return;
          // Let a click on an option land before the list disappears.
          blurTimer.current = window.setTimeout(() => close(true), 150);
        }}
        onKeyDown={onKeyDown}
        className={`w-full rounded-xl border border-line bg-[#060b16]/90 text-ink outline-none transition-colors placeholder:text-muted/65 focus:border-[var(--accent-primary)]/65 ${
          compact ? 'py-1.5 pl-7 text-xs' : 'py-2 pl-8 text-sm'
        } ${rightPad}`}
      />

      <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
        {busy && <Loader2 size={14} aria-label="Loading city" className="animate-spin text-accent" />}
        {showClear ? (
          <button
            type="button"
            aria-label="Reset to the default city"
            title="Back to the default city"
            onClick={reset}
            className="rounded-md p-1 text-muted transition-colors hover:bg-raised hover:text-ink"
          >
            <X size={13} aria-hidden="true" />
          </button>
        ) : (
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        )}
      </div>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching cities"
          className="absolute top-full left-0 z-40 mt-1 max-h-64 w-full min-w-56 overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-[0_14px_40px_rgba(0,0,0,0.5)]"
        >
          {searchState === 'searching' && (
            <li className="px-3 py-2 text-xs text-muted" role="status">
              Searching…
            </li>
          )}

          {searchState === 'error' && (
            <li className="px-3 py-2 text-xs text-coral" role="status">
              Couldn’t search for cities. Check your connection and try again.
            </li>
          )}

          {searchState === 'done' && results.length === 0 && (
            <li className="px-3 py-2 text-xs text-muted" role="status">
              No city found for ‘{trimmed}’
            </li>
          )}

          {searchState === 'done' &&
            results.map((place, index) => {
              const active = index === activeIndex;
              return (
                <li
                  key={`${place.latitude},${place.longitude}`}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(place)}
                  className={`cursor-pointer px-3 py-1.5 text-sm ${active ? 'bg-raised text-ink' : 'text-muted'}`}
                >
                  <span className="font-medium text-ink">{place.name}</span>
                  {(place.admin1 || place.country) && (
                    <span className="text-muted"> · {[place.admin1, place.country].filter(Boolean).join(', ')}</span>
                  )}
                </li>
              );
            })}
        </ul>
      )}
    </div>
  );
}
