import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export type FilterValues = Record<string, string>;

/**
 * List-page state kept in the URL (`?q=&status=&page=`) so views are shareable and survive the back button.
 * Changing any filter other than `page` resets the page to 1.
 */
export function useUrlFilters<T extends FilterValues>(defaults: T) {
  const [params, setParams] = useSearchParams();

  const filters = useMemo(() => {
    const out = { ...defaults } as FilterValues;
    (Object.keys(defaults) as string[]).forEach((k) => {
      const v = params.get(k);
      if (v !== null) out[k] = v;
    });
    return out as T;
  }, [params, defaults]);

  const setFilters = useCallback(
    (patch: Partial<T>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const touchesNonPage = Object.keys(patch).some((k) => k !== 'page');
          Object.entries(patch).forEach(([k, v]) => {
            if (v === undefined || v === '' || v === defaults[k]) next.delete(k);
            else next.set(k, String(v));
          });
          if (touchesNonPage && !('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams, defaults],
  );

  const reset = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);

  const activeCount = useMemo(
    () => (Object.keys(defaults) as string[]).filter((k) => !['page', 'per_page', 'sort', 'q'].includes(k) && filters[k] !== defaults[k]).length,
    [filters, defaults],
  );

  return { filters, setFilters, reset, activeCount };
}
