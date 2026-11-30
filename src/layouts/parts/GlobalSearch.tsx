import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckSquare, FileText, Search, User } from 'lucide-react';
import { api, type SearchResult } from '@/services';
import { useClickOutside } from '@/hooks/useClickOutside';
import { cn } from '@/lib/utils';

type Result = SearchResult;

const groupIcon = { Clients: User, Policies: FileText, Tasks: CheckSquare };

export function GlobalSearch() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useClickOutside(wrapRef, () => setOpen(false), open);

  useEffect(() => {
    let cancelled = false;
    void api.search.search(query).then((r) => {
      if (!cancelled) {
        setResults(r);
        setActive(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  // Ctrl/Cmd + K focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const go = (r: Result) => {
    navigate(r.href);
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      go(results[active]);
    }
  };

  const groups = (['Clients', 'Policies', 'Tasks'] as const)
    .map((g) => ({ g, items: results.filter((r) => r.group === g) }))
    .filter((x) => x.items.length);

  return (
    <div ref={wrapRef} className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search…"
        className="h-9 w-full rounded-full border border-transparent bg-slate-100 pl-9 pr-14 text-sm text-slate-900 placeholder:text-slate-500 hover:bg-slate-200/60 focus:bg-surface focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/20 transition-colors"
        aria-label="Global search"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md bg-surface/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-line sm:block">
        Ctrl K
      </kbd>

      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-line bg-surface shadow-pop animate-pop-in">
          {groups.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">No results for “{query}”</p>
          ) : (
            <div className="max-h-80 overflow-y-auto py-1.5">
              {groups.map(({ g, items }) => {
                const Icon = groupIcon[g];
                return (
                  <div key={g}>
                    <p className="px-4 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{g}</p>
                    {items.map((r) => {
                      const idx = results.indexOf(r);
                      return (
                        <button
                          key={r.id}
                          onMouseEnter={() => setActive(idx)}
                          onClick={() => go(r)}
                          className={cn('flex w-full items-center gap-3 px-4 py-2 text-left cursor-pointer', idx === active && 'bg-navy-50')}
                        >
                          <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-slate-800">{r.label}</span>
                            <span className="block truncate text-xs text-slate-500">{r.sublabel}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
