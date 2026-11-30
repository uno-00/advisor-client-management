import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { Checkbox } from '@/components/ui/Checkbox';
import { Skeleton } from '@/components/ui/Feedback';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  /** Tailwind classes for the cell/header (width, alignment). */
  className?: string;
  /** Hide this column below the `md` breakpoint. */
  hideBelowMd?: boolean;
  /** Hide this column below the `2xl` breakpoint (wide tables on laptop screens). */
  hideBelow2xl?: boolean;
}

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  rowKey: (row: T) => string;
  caption: string;
  loading?: boolean;
  skeletonRows?: number;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  /** Selection (bulk actions). */
  selectedIds?: Set<string>;
  onToggleRow?: (id: string) => void;
  onToggleAll?: (ids: string[], on: boolean) => void;
  onRowClick?: (row: T) => void;
  /** Right-aligned actions cell (e.g. a `⋯` menu). */
  rowActions?: (row: T) => ReactNode;
  /** Card layout below `sm`. When omitted, the table scrolls horizontally on small screens. */
  mobileCard?: (row: T) => ReactNode;
  empty?: ReactNode;
}

export function DataTable<T>({ columns, data, rowKey, caption, loading, skeletonRows = 6, sort, onSortChange, selectedIds, onToggleRow, onToggleAll, onRowClick, rowActions, mobileCard, empty }: DataTableProps<T>) {
  const selectable = !!selectedIds && !!onToggleRow;
  const ids = data.map(rowKey);
  const selectedOnPage = selectable ? ids.filter((id) => selectedIds!.has(id)).length : 0;
  const allSelected = ids.length > 0 && selectedOnPage === ids.length;

  const nextSort = (key: string): SortState => ({ key, dir: sort?.key === key && sort.dir === 'asc' ? 'desc' : 'asc' });

  if (!loading && data.length === 0) return <div className="rounded-2xl border border-line bg-surface py-6 shadow-card">{empty}</div>;

  const colSpan = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);

  return (
    <div>
      {mobileCard && (
        <ul className="space-y-2 sm:hidden" aria-label={caption}>
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <li key={i} className="rounded-2xl border border-line bg-surface p-4">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="mt-2 h-3 w-3/4" />
                </li>
              ))
            : data.map((row) => (
                <li key={rowKey(row)} className="rounded-2xl border border-line bg-surface p-4 shadow-card">
                  {mobileCard(row)}
                </li>
              ))}
        </ul>
      )}

      <div className={cn('overflow-x-auto rounded-2xl border border-line bg-surface shadow-card', mobileCard && 'hidden sm:block')}>
        <table className="w-full min-w-[640px] text-left text-[13.5px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              {selectable && (
                <th className="w-10 px-4 py-3">
                  <Checkbox aria-label="Select all rows on this page" checked={allSelected} indeterminate={selectedOnPage > 0 && !allSelected} onChange={(e) => onToggleAll?.(ids, e.target.checked)} />
                </th>
              )}
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('px-4 py-3', c.hideBelowMd && 'hidden md:table-cell', c.hideBelow2xl && 'hidden 2xl:table-cell', c.className)}>
                    {c.sortable && onSortChange ? (
                      <button onClick={() => onSortChange(nextSort(c.key))} className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800 cursor-pointer">
                        {c.header}
                        {active ? sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
              {rowActions && <th className="w-12 px-4 py-3"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading
              ? Array.from({ length: skeletonRows }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={colSpan} className="px-4 py-3">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              : data.map((row) => {
                  const id = rowKey(row);
                  const selected = selectable && selectedIds!.has(id);
                  return (
                    <tr
                      key={id}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={cn('h-[52px] transition-colors hover:bg-slate-50', selected && 'bg-navy-50/50', onRowClick && 'cursor-pointer')}
                    >
                      {selectable && (
                        <td className="px-4" onClick={(e) => e.stopPropagation()}>
                          <Checkbox aria-label="Select row" checked={selected} onChange={() => onToggleRow!(id)} />
                        </td>
                      )}
                      {columns.map((c) => (
                        <td key={c.key} className={cn('px-4 py-2', c.hideBelowMd && 'hidden md:table-cell', c.hideBelow2xl && 'hidden 2xl:table-cell', c.className)}>
                          {c.cell(row)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="px-2 text-right" onClick={(e) => e.stopPropagation()}>
                          {rowActions(row)}
                        </td>
                      )}
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
