import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem<K extends string = string> {
  key: K;
  label: string;
  count?: number;
  icon?: ReactNode;
}

interface TabsProps<K extends string> {
  tabs: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  variant?: 'underline' | 'pill';
  className?: string;
  /** Accessible name for the tab list. */
  label?: string;
}

/** Controlled, keyboard-accessible tabs (Left/Right/Home/End). Panels are rendered by the caller with `role="tabpanel"`. */
export function Tabs<K extends string>({ tabs, value, onChange, variant = 'underline', className, label = 'Sections' }: TabsProps<K>) {
  const id = useId();

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.key === value);
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    onChange(tabs[next].key);
    document.getElementById(`${id}-${tabs[next].key}`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(variant === 'underline' ? 'flex gap-1 overflow-x-auto border-b border-line' : 'inline-flex gap-1 rounded-xl bg-slate-100 p-1', className)}
    >
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            id={`${id}-${t.key}`}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400',
              variant === 'underline'
                ? cn('-mb-px border-b-2 px-3 py-2.5', active ? 'border-navy-700 text-navy-800' : 'border-transparent text-slate-500 hover:text-slate-800')
                : cn('rounded-lg px-3 py-1.5', active ? 'bg-surface text-navy-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'),
            )}
          >
            {t.icon}
            {t.label}
            {t.count !== undefined && (
              <span className={cn('rounded-full px-1.5 py-0.5 text-[11px] font-semibold', active ? 'bg-navy-50 text-navy-700' : 'bg-slate-100 text-slate-500')}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
