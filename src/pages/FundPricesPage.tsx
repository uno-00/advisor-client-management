// Fund Prices: the "Daily Unit Prices — PRULink Peso Funds" table, as Pru Life UK publishes it (Dollar Funds not
// included). The server updates the prices from Pru Life UK's website every day and whenever this page is opened and
// the last check is a few hours old; "Update now" checks right away.
import { ExternalLink, LineChart, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Notice, PageHeader } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useFundPrices, useRefreshFundPrices } from '@/features/policies/hooks';
import { userMessage } from '@/services';
import { timeAgo } from '@/lib/utils';

/** "2026-11-25" → "25-Nov-26", the way the Pru Life UK page writes dates. */
function pruDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
  return `${d}-${month}-${y.slice(2)}`;
}

const price = (n?: number | null) => (n === undefined || n === null ? '—' : n.toFixed(5));

function Change({ pct }: { pct?: number | null }) {
  if (pct === undefined || pct === null) return <span className="text-slate-400">—</span>;
  const tone = pct > 0 ? 'text-emerald-600' : pct < 0 ? 'text-red-600' : 'text-slate-600';
  return <span className={`font-semibold tabular-nums ${tone}`}>{pct.toFixed(2)}%</span>;
}

export default function FundPricesPage() {
  const toast = useToast();
  const { data, isPending, isError, error, refetch } = useFundPrices();
  const refresh = useRefreshFundPrices();
  const [previous, latest] = data?.dates.length === 2 ? data.dates : [undefined, data?.dates[0]];

  const update = () =>
    refresh.mutate(undefined, {
      onSuccess: (d) => toast(d.ok ? { kind: 'success', title: 'Fund prices are up to date' } : { kind: 'error', title: 'Could not update the fund prices', description: d.message ?? undefined }),
      onError: (e) => toast({ kind: 'error', title: 'Could not update the fund prices', description: userMessage(e) }),
    });

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader
        title="Fund Prices"
        subtitle={data?.checkedAt ? `Daily unit prices from Pru Life UK · last checked ${timeAgo(data.checkedAt)}` : 'Daily unit prices from Pru Life UK'}
        actions={
          <>
            {data?.sourceUrl && (
              <a href={data.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                <ExternalLink className="h-4 w-4" /> Pru Life UK page
              </a>
            )}
            <Button variant="secondary" leftIcon={<RefreshCw className={`h-4 w-4 ${refresh.isPending ? 'animate-spin' : ''}`} />} onClick={update} disabled={refresh.isPending}>
              Update now
            </Button>
          </>
        }
      />

      {data && !data.ok && data.message && <Notice tone="warning">{data.message} Showing the last prices that were saved.</Notice>}

      {isError ? (
        <ErrorState title="Couldn't load the fund prices" description={userMessage(error)} onRetry={() => void refetch()} />
      ) : isPending ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : !data || data.groups.length === 0 ? (
        <EmptyState icon={<LineChart className="h-5 w-5" />} title="No fund prices yet" description="Click “Update now” to get today's PRULink Peso fund prices from Pru Life UK (needs an internet connection)." action={<Button size="sm" onClick={update} loading={refresh.isPending}>Update now</Button>} />
      ) : (
        <section className="space-y-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">Daily Unit Prices</h2>
            <p className="text-base font-medium text-slate-700">PRULink Peso Funds</p>
          </div>
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Daily unit prices of the PRULink Peso Funds</caption>
                <thead>
                  <tr className="bg-[#68737a] text-white">
                    <th scope="col" className="px-4 py-3.5 text-left font-semibold">Investment of variable life insurance contracts</th>
                    <th scope="col" className="w-[16%] px-4 py-3.5 text-center font-medium">{previous ? pruDate(previous) : ''}</th>
                    <th scope="col" className="w-[16%] px-4 py-3.5 text-center font-medium">{latest ? pruDate(latest) : ''}</th>
                    <th scope="col" className="w-[16%] px-4 py-3.5 text-center font-semibold">Daily Change</th>
                  </tr>
                </thead>
                {data.groups.map((g) => (
                  <tbody key={g.riskClass} className="divide-y divide-line">
                    <tr>
                      <th scope="colgroup" colSpan={4} className="px-5 py-3 text-left text-base font-semibold text-red-600 dark:text-red-400">{g.riskClass}</th>
                    </tr>
                    {g.funds.map((f) => (
                      <tr key={f.fundName}>
                        <th scope="row" className="bg-red-50 px-6 py-3.5 text-left font-normal text-slate-800 dark:bg-red-950/30">{f.fundName}</th>
                        <td className="border-l border-line px-4 py-3.5 text-center tabular-nums text-slate-700">{price(f.previousPrice)}</td>
                        <td className="border-l border-line px-4 py-3.5 text-center font-semibold tabular-nums text-slate-900">{price(f.latestPrice)}</td>
                        <td className="border-l border-line px-4 py-3.5 text-center"><Change pct={f.dailyChangePct} /></td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </Card>
          <p className="text-xs leading-relaxed text-slate-500">
            Source: Pru Life UK (PRULink Peso Funds only). Pru Life UK posts the prices on or before 12:00 noon of the next working day; this page updates
            itself every day. For information only — the official values of a client's funds are on the Policy Information Report.
          </p>
        </section>
      )}
    </div>
  );
}
