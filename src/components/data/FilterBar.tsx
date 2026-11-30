import { useEffect, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useDebounce } from '@/hooks/useDebounce';

interface FilterBarProps {
  search: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder?: string;
  /** Accessible name when the visible placeholder is shorter (defaults to the placeholder). */
  searchLabel?: string;
  /** Select/date controls rendered after the search box. */
  children?: ReactNode;
  activeCount?: number;
  onClear?: () => void;
  /** Right-aligned extras (Export, Columns). */
  actions?: ReactNode;
}

/** Search box (debounced 300 ms, URL-synced by the caller) + filter controls + clear. */
export function FilterBar({ search, onSearchChange, searchPlaceholder = 'Search…', searchLabel, children, activeCount = 0, onClear, actions }: FilterBarProps) {
  const [text, setText] = useState(search);
  const debounced = useDebounce(text, 300);

  // Push the debounced value up…
  useEffect(() => {
    if (debounced !== search) onSearchChange(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  // …and accept external resets (Clear, back button).
  useEffect(() => {
    setText(search);
  }, [search]);

  const hasAny = activeCount > 0 || text !== '';

  return (
    <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
      <div className="relative min-w-[180px] flex-1 sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchLabel ?? searchPlaceholder}
          className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-8 text-sm placeholder:text-slate-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500/20"
        />
        {text && (
          <button onClick={() => setText('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label="Clear search">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {children}
      {hasAny && onClear && (
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear{activeCount > 0 ? ` (${activeCount})` : ''}
        </Button>
      )}
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}
