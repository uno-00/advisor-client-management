import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/FormField';

interface PaginationProps {
  page: number;
  perPage: number;
  total: number;
  onPageChange: (page: number) => void;
  onPerPageChange?: (perPage: number) => void;
  perPageOptions?: number[];
}

export function Pagination({ page, perPage, total, onPageChange, onPerPageChange, perPageOptions = [10, 25, 50, 100] }: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = Math.min(total, page * perPage);

  return (
    <nav aria-label="Pagination" className="flex flex-col items-center justify-between gap-3 py-3 text-sm text-slate-500 sm:flex-row">
      <p aria-live="polite">
        {total === 0 ? 'No results' : <>Showing <span className="font-medium text-slate-700">{from}–{to}</span> of <span className="font-medium text-slate-700">{total}</span></>}
      </p>
      <div className="flex items-center gap-3">
        {onPerPageChange && (
          <label className="flex items-center gap-2">
            <span className="hidden sm:inline">Rows</span>
            <Select aria-label="Rows per page" className="h-8 w-20 py-0 text-xs" value={perPage} onChange={(e) => onPerPageChange(Number(e.target.value))}>
              {perPageOptions.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </Select>
          </label>
        )}
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[88px] text-center text-xs text-slate-600">Page {page} of {lastPage}</span>
          <Button variant="secondary" size="icon" className="h-8 w-8" disabled={page >= lastPage} onClick={() => onPageChange(page + 1)} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
