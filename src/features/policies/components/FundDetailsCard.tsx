// Fund details of an investment-linked policy: the value as of today (units from the last Policy Information Report ×
// the latest PRULink Peso Fund price from Pru Life UK), next to the values on the report itself.
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { formatPeso } from '@/lib/money';
import { todayManila } from '@/lib/manila';
import { formatDate } from '@/lib/utils';
import { queryKeys } from '@/lib/queryKeys';
import type { PolicyDetail } from '@/types/policies';
import { useFundPrices } from '../hooks';

const num = (n?: number, max = 5) => (n === undefined || n === null ? '—' : n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: max }));
const longDate = (iso: string) => formatDate(iso, { month: 'long', day: 'numeric', year: 'numeric' });

function Change({ pct }: { pct?: number }) {
  if (pct === undefined || pct === null) return null;
  const up = pct > 0;
  const tone = pct === 0 ? 'text-slate-500' : up ? 'text-emerald-600' : 'text-red-600';
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${tone}`}>
      {pct !== 0 && (up ? <ArrowUpRight className="h-3 w-3" aria-hidden /> : <ArrowDownRight className="h-3 w-3" aria-hidden />)}
      {up ? '+' : ''}
      {pct.toFixed(2)}%
    </span>
  );
}

export function FundDetailsCard({ policy }: { policy: PolicyDetail }) {
  const qc = useQueryClient();
  const funds = policy.funds ?? [];
  // Opening the policy also keeps the PRULink Peso prices current (the server checks Pru Life UK when they're old);
  // when new prices arrive, this policy is reloaded so its values follow.
  const prices = useFundPrices();
  const lastChecked = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const checked = prices.data?.checkedAt;
    if (lastChecked.current !== undefined && checked !== lastChecked.current) void qc.invalidateQueries({ queryKey: queryKeys.policies.detail(policy.id) });
    if (prices.data) lastChecked.current = checked;
  }, [prices.data, qc, policy.id]);

  const reportTotal = policy.fundValueCents ?? funds.reduce((s, f) => s + f.fundValueCents, 0);
  const today = policy.currentFundValueCents ?? null;
  const priceDate = funds.map((f) => f.latestPriceDate).filter(Boolean).sort().at(-1);
  const diff = today !== null ? today - reportTotal : null;

  return (
    <Card>
      <CardHeader
        title="Fund details"
        action={<Link to="/fund-prices" className="text-sm font-medium text-navy-700 hover:underline">Daily fund prices</Link>}
      />
      <CardBody className="space-y-4">
        {today !== null && (
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Fund value as of {longDate(todayManila())}</p>
              <p className="text-2xl font-semibold tabular-nums text-slate-900">{formatPeso(today)}</p>
            </div>
            <div className="text-right text-xs text-slate-500">
              {diff !== null && diff !== 0 && (
                <p className={`font-medium ${diff > 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {diff > 0 ? '+' : '−'}
                  {formatPeso(Math.abs(diff))} since the report
                </p>
              )}
              {priceDate && <p>Pru Life UK unit prices of {formatDate(priceDate)}</p>}
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Funds of {policy.policyNumber}</caption>
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th scope="col" className="py-2 pr-3 font-medium">Fund</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Unit balance</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Report value</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Latest unit price</th>
                <th scope="col" className="py-2 text-right font-medium">Value today</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {funds.map((f) => (
                <tr key={f.id}>
                  <td className="py-2.5 pr-3 text-slate-800">{f.fundName}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">
                    {num(f.currentUnits ?? f.unitBalance, 4)}
                    {!!f.addedUnits && <span className="block text-xs text-emerald-600">+{num(f.addedUnits, 4)} from premiums since the report</span>}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">
                    {formatPeso(f.fundValueCents)}
                    <span className="block text-xs text-slate-400">{f.unitPrice !== undefined ? `@ ${num(f.unitPrice)}` : ''}{f.priceDate ? ` · ${formatDate(f.priceDate)}` : ''}</span>
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">
                    {f.latestUnitPrice !== undefined ? (
                      <>
                        {num(f.latestUnitPrice)}
                        <span className="block"><Change pct={f.dailyChangePct} /></span>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">No Peso fund price</span>
                    )}
                  </td>
                  <td className="py-2.5 text-right font-medium tabular-nums text-slate-900">{f.currentValueCents !== undefined ? formatPeso(f.currentValueCents) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">
          {policy.fundProjection
            ? 'Value today = (units on the last Policy Information Report + units bought by the premiums recorded since) × the latest PRULink Peso Fund price from Pru Life UK, less the monthly charges since the report (see the projection below).'
            : 'Value today = units on the last Policy Information Report × the latest PRULink Peso Fund price from Pru Life UK. Units change when premiums are paid, so import the newest report to bring the units up to date.'}
        </p>
      </CardBody>
    </Card>
  );
}
