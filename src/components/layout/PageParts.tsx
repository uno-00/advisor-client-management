import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Page title row used by every module page. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const toneClass = { neutral: 'text-slate-900', danger: 'text-red-600', warning: 'text-amber-700', success: 'text-emerald-700' } as const;

/** Small headline figure. Values wear text colors; the label always names the number. */
export function StatTile({ label, value, hint, tone = 'neutral' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: keyof typeof toneClass }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={cn('mt-1 text-xl font-semibold tabular-nums', toneClass[tone])}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}

/** Calm information strip, e.g. "Flag only — nothing is lapsed automatically". */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' }) {
  return (
    <div role="note" className={cn('flex items-start gap-2 rounded-xl px-4 py-3 text-sm', tone === 'warning' ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-700')}>
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

/** Pill tabs for list views (status filters). */
export function SegmentTabs<K extends string>({ value, onChange, items, label }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
      {items.map((i) => (
        <button
          key={i.key}
          role="tab"
          aria-selected={value === i.key}
          onClick={() => onChange(i.key)}
          className={cn('rounded-lg px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer', value === i.key ? 'bg-surface text-slate-900 shadow-sm dark:bg-slate-300' : 'text-slate-500 hover:text-slate-800')}
        >
          {i.label}
          {i.count !== undefined && <span className="ml-1.5 text-xs tabular-nums text-slate-400">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}
