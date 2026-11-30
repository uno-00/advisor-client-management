// Automatic fund value projection (PRULink Assurance Account Plus): the value today grown at 4%, 8% and 10% a year,
// adding each future year's premiums as invested by the plan's Regular Premium Allocation Schedule.
import { Link } from 'react-router-dom';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatPeso } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import type { FundProjection } from '@/types/domain';

const yearsLabel = (s: { fromYear: number; toYear: number | null }) =>
  s.toYear === null ? `Year ${s.fromYear} onwards` : s.fromYear === s.toYear ? `Year ${s.fromYear}` : `Years ${s.fromYear}–${s.toYear}`;

export function FundProjectionCard({ projection: p }: { projection: FundProjection }) {
  return (
    <Card>
      <CardHeader
        title="Fund value projection"
        subtitle={`${p.plan} · policy year ${p.policyYear} · ${p.allocationPct}% of each premium is invested${p.payYears ? ` · premiums for ${p.payYears} years` : ''}`}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap gap-2" aria-label="Premium allocation schedule">
          {p.schedule.map((s) => {
            const current = p.policyYear >= s.fromYear && (s.toYear === null || p.policyYear <= s.toYear);
            return (
              <Badge key={s.fromYear} tone={current ? 'navy' : 'neutral'}>
                {yearsLabel(s)}: {s.pct}%
              </Badge>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Projected fund value at 4%, 8% and 10% a year</caption>
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th scope="col" className="py-2 pr-3 font-medium">In</th>
                <th scope="col" className="py-2 pr-3 font-medium">Policy year</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Premiums paid</th>
                {p.rates.map((r) => (
                  <th key={r} scope="col" className="py-2 pr-3 text-right font-medium last:pr-0">At {r}%</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {p.rows.map((row) => (
                <tr key={row.yearsFromNow}>
                  <td className="py-2.5 pr-3 text-slate-800">
                    {row.yearsFromNow} {row.yearsFromNow === 1 ? 'year' : 'years'}
                    <span className="block text-xs text-slate-500">{formatDate(row.date)}{row.age !== null ? ` · age ${row.age}` : ''}</span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700">{row.policyYear}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">{formatPeso(row.premiumsPaidCents)}</td>
                  {p.rates.map((r) => (
                    <td key={r} className="py-2.5 pr-3 text-right font-medium tabular-nums text-slate-900 last:pr-0">{formatPeso(row.values[String(r)] ?? 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>
            Starts from the fund value today ({formatPeso(p.startValueCents)}) and adds {formatPeso(p.annualPremiumCents)} of premiums a year{p.payYears ? ` until policy year ${p.payYears} (after that the fund keeps growing without new premiums)` : ''}, invested by the allocation schedule above,
            split like the report: {p.fundSplit.map((f) => `${f.fundName} ${f.pct}%`).join(', ')}.
          </li>
          <li>
            {p.paymentsSinceReport > 0
              ? `${p.paymentsSinceReport} ${p.paymentsSinceReport === 1 ? 'premium' : 'premiums'} paid since the report ${p.paymentsSinceReport === 1 ? 'is' : 'are'} already included in the value today.`
              : 'No premium has been recorded since the report yet; record payments in Premium Payments and they are added automatically.'}
          </li>
          {p.charges && p.charges.source !== 'none' ? (
            <li>
              Monthly charges (cost of insurance, policy fee, riders) of <strong className="text-slate-700">{formatPeso(p.charges.monthlyCents)}</strong> are deducted
              {p.charges.source === 'reports' && p.charges.from && p.charges.to
                ? `, worked out from this client's reports of ${formatDate(p.charges.from)} and ${formatDate(p.charges.to)}`
                : p.charges.source === 'contract'
                  ? ` — from the ${p.plan} contract: insurance charge ${formatPeso(p.charges.insuranceCents ?? 0)} (₱${p.charges.insurancePer1000} per ₱1,000 of the sum assured a year) + policy fee ${formatPeso(p.charges.policyFeeCents ?? 0)}${p.charges.afterTermPolicyFeeCents && p.charges.afterTermPolicyFeeCents !== p.charges.policyFeeCents ? ` (${formatPeso(p.charges.afterTermPolicyFeeCents)} after the premium paying period)` : ''}`
                  : ` — the estimate for this plan set in Settings (it switches to this client's own charges once two reports are imported)`}
              {p.charges.sinceReportCents ? `; ${formatPeso(p.charges.sinceReportCents)} of it since the report is already taken from the value today` : ''}.
            </li>
          ) : null}
          {p.charges?.source === 'contract' && (
            <li className="text-amber-700">
              The contract's insurance charge rises with the insured's age, and rider charges are not listed in it, so values further out will be lower than shown.
              {p.charges.sumAssuredMissing ? ' The sum assured is missing on this policy, so no insurance charge is deducted — add it on the policy.' : ''} Importing a second report of
              this policy switches to the client's actual charges.
            </li>
          )}
          {p.amcPct !== null && p.amcPct !== undefined && (
            <li>
              Fund management charge (AMC) of {p.amcPct.toFixed(2)}% a year, weighted by the fund split, is taken from the projected growth (the rates below are before AMC).
              {p.amcMissing?.length ? ` No AMC is listed for: ${p.amcMissing.join(', ')}.` : ''}
            </li>
          )}
          {(!p.charges || p.charges.source === 'none') && (
            <li className="font-medium text-amber-700">
              Monthly charges (cost of insurance, policy fee, riders) are not deducted yet, so actual values will be lower. Set an estimate for this plan in{' '}
              <Link to="/settings/profile" className="underline">Settings → Fund projection charges</Link>, or import a second report of this policy.
            </li>
          )}
          <li>The 4%, 8% and 10% rates are illustrations, not guarantees.</li>
        </ul>
      </CardBody>
    </Card>
  );
}
