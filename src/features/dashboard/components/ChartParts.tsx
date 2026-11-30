import { useState, type ReactNode } from 'react';
import { Table2, BarChart3 } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';

export interface LegendItem {
  label: string;
  color: string;
  dashed?: boolean;
}

export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5 text-xs text-slate-600">
          {i.dashed ? (
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: i.color }} />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Floating tooltip shell used by every Recharts chart. Values wear text tokens; color is carried by the swatch. */
export function ChartTooltip({
  active,
  label,
  rows,
}: {
  active?: boolean;
  label?: ReactNode;
  rows: { name: string; value: string; color: string }[];
}) {
  if (!active || rows.length === 0) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 shadow-pop">
      {label && <p className="mb-1 text-xs font-semibold text-slate-800">{label}</p>}
      {rows.map((r) => (
        <p key={r.name} className="flex items-center gap-2 text-xs text-slate-600">
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: r.color }} />
          <span>{r.name}</span>
          <span className="ml-auto pl-4 font-semibold tabular-nums text-slate-900">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

/** Card wrapper offering a chart / table toggle (accessible, non-color alternative to the plot). */
export function ChartCard({
  title,
  subtitle,
  legend,
  loading,
  error,
  onRetry,
  chart,
  table,
  height = 260,
}: {
  title: string;
  subtitle?: string;
  legend?: LegendItem[];
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
  chart: ReactNode;
  table: { head: string[]; rows: (string | number)[][] };
  height?: number;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card>
      <CardHeader
        title={title}
        subtitle={subtitle}
        action={
          <div className="flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="View">
            {(['chart', 'table'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                aria-label={`${v} view`}
                className={`rounded-md p-1.5 cursor-pointer ${view === v ? 'bg-surface text-navy-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
              >
                {v === 'chart' ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
              </button>
            ))}
          </div>
        }
      />
      <CardBody>
        {legend && legend.length > 1 && <div className="mb-3"><Legend items={legend} /></div>}
        {error ? (
          <div style={{ minHeight: height }} className="flex items-center justify-center">
            <ErrorState inline title="Couldn't load this chart" onRetry={onRetry} />
          </div>
        ) : loading ? (
          <div style={{ height }}>
            <Skeleton className="h-full w-full" />
          </div>
        ) : view === 'chart' ? (
          <div style={{ height }}>{chart}</div>
        ) : (
          <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: height }}>
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  {table.head.map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j} className="px-3 py-2 tabular-nums text-slate-700">{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
