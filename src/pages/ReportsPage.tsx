import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Select } from '@/components/ui/FormField';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PageHeader, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { chartAnimate, useChartTheme } from '@/config/chartTheme';
import { ChartCard, ChartTooltip } from '@/features/dashboard/components/ChartParts';
import { useReport } from '@/features/modules/hooks';
import { METHOD_LABEL, PRODUCT_LABEL } from '@/features/policies/constants';
import { api, userMessage } from '@/services';
import { downloadCsv, toCsv } from '@/lib/csv';
import { todayManila } from '@/lib/manila';
import { centsToPesos, formatPeso, formatPesoCompact } from '@/lib/money';
import { MODE_LABEL } from '@/lib/premiums';
import { formatDate } from '@/lib/utils';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import { PREMIUM_LABEL } from './PaymentsPage';

// Fixed categorical order from the validated palette: red, blue, gold, teal.

export default function ReportsPage() {
  const { seriesColors, chartAxis, chartGrid, chartCursor } = useChartTheme();
  const [red, blue, , teal] = seriesColors;
  const toast = useToast();
  const [months, setMonths] = useState<3 | 6 | 12>(6);
  const { data, isPending, isError, refetch } = useReport(months);
  const k = data?.kpis;

  const exportKind = async (kind: 'clients' | 'policies' | 'premiums' | 'summary') => {
    try {
      const stamp = todayManila();
      if (kind === 'clients') {
        const rows = await api.clients.listAll({});
        downloadCsv(`clients-${stamp}.csv`, toCsv(['Name', 'Status', 'Mobile', 'Email', 'Active policies', 'Annual premium (PHP)', 'Client since'], rows.map((r) => [r.fullName, r.status, r.phone, r.email, r.activePolicyCount, centsToPesos(r.annualPremiumCents), r.clientSince])));
      } else if (kind === 'policies') {
        const rows = await api.policies.listAll({});
        downloadCsv(`policies-${stamp}.csv`, toCsv(['Policy number', 'Owner', 'Product', 'Type', 'Status', 'Premium (PHP)', 'Frequency', 'Annual premium (PHP)', 'Method', 'Issue date'], rows.map((r) => [r.policyNumber, r.ownerName, r.productName, PRODUCT_LABEL[r.productType], POLICY_STATUS_LABEL[r.status], centsToPesos(r.premiumCents), MODE_LABEL[r.mode], centsToPesos(r.annualPremiumCents), METHOD_LABEL[r.paymentMethod], r.issueDate])));
      } else if (kind === 'premiums') {
        const rows = await api.payments.listAll({});
        downloadCsv(`premiums-${stamp}.csv`, toCsv(['Policy number', 'Owner', 'Due date', 'Amount (PHP)', 'Received (PHP)', 'Balance (PHP)', 'Status'], rows.map((r) => [r.policyNumber, r.ownerName, r.dueDate, centsToPesos(r.amountCents), centsToPesos(r.paidCents), centsToPesos(r.balanceCents), PREMIUM_LABEL[r.status]])));
      } else if (data) {
        downloadCsv(`report-${months}m-${stamp}.csv`, toCsv(['Month', 'APE issued (PHP)', 'Target (PHP)', 'Premium due (PHP)', 'Collected (PHP)'], data.salesByMonth.map((m, i) => [m.month, centsToPesos(m.apeCents), centsToPesos(m.targetCents), centsToPesos(data.collectionsByMonth[i].dueCents), centsToPesos(data.collectionsByMonth[i].collectedCents)])));
      }
      toast({ kind: 'success', title: 'Export ready', description: 'The CSV opens in Excel.' });
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', description: userMessage(e) });
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader
        title="Reports & Analytics"
        subtitle={data ? `${formatDate(data.range.from)} – ${formatDate(data.range.to)} · every figure is calculated from your records` : 'Production, collections and pipeline.'}
        actions={
          <Select aria-label="Report period" className="w-auto min-w-44" value={String(months)} onChange={(e) => setMonths(Number(e.target.value) as 3 | 6 | 12)}>
            <option value="3">Last 3 months</option>
            <option value="6">Last 6 months</option>
            <option value="12">Last 12 months</option>
          </Select>
        }
      />

      {isError ? (
        <ErrorState inline title="Couldn't build the report" onRetry={() => void refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="APE issued" value={k ? formatPeso(k.apeIssuedCents) : '—'} hint={k ? `${k.newPolicies} new policies` : undefined} />
            <StatTile label="New clients" value={k?.newClients ?? '—'} />
            <StatTile label="Collection rate" value={k ? `${k.collectionRate}%` : '—'} hint="Verified ÷ due so far" tone={k && k.collectionRate < 85 ? 'warning' : 'success'} />
            <StatTile label="Overdue now" value={k ? formatPeso(k.overdueCents) : '—'} tone={k?.overdueCents ? 'danger' : 'neutral'} />
            <StatTile label="Lapsed policies" value={k?.lapsedPolicies ?? '—'} hint="Marked lapsed by you" />
            <StatTile label="Pipeline win rate" value={k ? `${k.winRate}%` : '—'} hint="Won ÷ (won + lost)" />
            <StatTile label="Tasks completed" value={k?.tasksCompleted ?? '—'} />
            <StatTile label="Monthly target" value={data ? formatPeso(data.salesByMonth[0]?.targetCents ?? 0) : '—'} hint="Change it in Settings" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Sales vs target"
              subtitle="Annualized premium of policies issued each month"
              loading={isPending}
              legend={[{ label: 'APE issued', color: red }, { label: 'Monthly target', color: blue, dashed: true }]}
              table={{ head: ['Month', 'APE issued', 'Target'], rows: (data?.salesByMonth ?? []).map((m) => [m.month, formatPeso(m.apeCents), formatPeso(m.targetCents)]) }}
              chart={
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.salesByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} {...chartGrid} />
                    <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: chartAxis.stroke }} tick={chartAxis.tick} />
                    <YAxis domain={[0, (max: number) => Math.max(max, data?.salesByMonth[0]?.targetCents ?? 0) * 1.08]} tickFormatter={(v: number) => formatPesoCompact(v)} tickLine={false} axisLine={false} tick={chartAxis.tick} width={64} />
                    <Tooltip cursor={{ fill: chartCursor.fill }} content={({ active, payload, label }) => <ChartTooltip active={active} label={label} rows={payload?.[0] ? [{ name: 'APE issued', value: formatPeso(Number(payload[0].value)), color: red }, { name: 'Target', value: formatPeso((payload[0].payload as { targetCents: number }).targetCents), color: blue }] : []} />} />
                    {data?.salesByMonth[0] && <ReferenceLine y={data.salesByMonth[0].targetCents} stroke={blue} strokeDasharray="5 4" strokeWidth={2} ifOverflow="extendDomain" />}
                    <Bar isAnimationActive={chartAnimate} dataKey="apeCents" fill={red} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              }
            />
            <ChartCard
              title="Premium collections"
              subtitle="Premium due so far vs verified payments received"
              loading={isPending}
              legend={[{ label: 'Due', color: blue }, { label: 'Collected', color: teal }]}
              table={{ head: ['Month', 'Due', 'Collected'], rows: (data?.collectionsByMonth ?? []).map((m) => [m.month, formatPeso(m.dueCents), formatPeso(m.collectedCents)]) }}
              chart={
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.collectionsByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                    <CartesianGrid vertical={false} {...chartGrid} />
                    <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: chartAxis.stroke }} tick={chartAxis.tick} />
                    <YAxis tickFormatter={(v: number) => formatPesoCompact(v)} tickLine={false} axisLine={false} tick={chartAxis.tick} width={64} />
                    <Tooltip cursor={{ fill: chartCursor.fill }} content={({ active, payload, label }) => <ChartTooltip active={active} label={label} rows={(payload ?? []).map((p) => ({ name: p.dataKey === 'dueCents' ? 'Due' : 'Collected', value: formatPeso(Number(p.value)), color: p.dataKey === 'dueCents' ? blue : teal }))} />} />
                    <Bar isAnimationActive={chartAnimate} dataKey="dueCents" fill={blue} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar isAnimationActive={chartAnimate} dataKey="collectedCents" fill={teal} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              }
            />
            <ChartCard
              title="Policies by status"
              subtitle="All policies on record"
              loading={isPending}
              table={{ head: ['Status', 'Policies'], rows: (data?.policiesByStatus ?? []).map((p) => [p.label, p.count]) }}
              chart={
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.policiesByStatus} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid horizontal={false} {...chartGrid} />
                    <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={chartAxis.tick} />
                    <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} tick={chartAxis.tick} width={84} />
                    <Tooltip cursor={{ fill: chartCursor.fill }} content={({ active, payload, label }) => <ChartTooltip active={active} label={label} rows={payload?.[0] ? [{ name: 'Policies', value: String(payload[0].value), color: blue }] : []} />} />
                    <Bar isAnimationActive={chartAnimate} dataKey="count" fill={blue} radius={[0, 4, 4, 0]} maxBarSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              }
            />
            <ChartCard
              title="Pipeline by stage"
              subtitle="Number of opportunities in each stage"
              loading={isPending}
              table={{ head: ['Stage', 'Opportunities', 'Expected premium'], rows: (data?.pipelineByStage ?? []).map((p) => [p.label, p.count, formatPeso(p.valueCents)]) }}
              chart={
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.pipelineByStage} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid horizontal={false} {...chartGrid} />
                    <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={chartAxis.tick} />
                    <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} tick={chartAxis.tick} width={104} />
                    <Tooltip cursor={{ fill: chartCursor.fill }} content={({ active, payload, label }) => <ChartTooltip active={active} label={label} rows={payload?.[0] ? [{ name: 'Opportunities', value: String(payload[0].value), color: red }, { name: 'Expected premium', value: formatPeso((payload[0].payload as { valueCents: number }).valueCents), color: red }] : []} />} />
                    <Bar isAnimationActive={chartAnimate} dataKey="count" fill={red} radius={[0, 4, 4, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              }
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Top products" subtitle="Active policies by annualized premium" />
              <CardBody>
                <table className="w-full text-sm">
                  <caption className="sr-only">Top products</caption>
                  <thead><tr className="text-left text-xs text-slate-500"><th scope="col" className="py-2 font-medium">Product</th><th scope="col" className="py-2 text-right font-medium">Policies</th><th scope="col" className="py-2 text-right font-medium">Annual premium</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {(data?.topProducts ?? []).map((p) => (
                      <tr key={p.name}><td className="py-2.5 text-slate-800">{p.name}</td><td className="py-2.5 text-right tabular-nums">{p.count}</td><td className="py-2.5 text-right tabular-nums">{formatPeso(p.apeCents)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Export" subtitle="CSV files open directly in Excel" />
              <CardBody className="space-y-2">
                {([['summary', 'This report (monthly figures)'], ['clients', 'All clients'], ['policies', 'All policies'], ['premiums', 'Premium installments']] as const).map(([kind, text]) => (
                  <Button key={kind} variant="secondary" className="w-full justify-start" leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportKind(kind)}>{text}</Button>
                ))}
                <p className="pt-1 text-xs text-slate-500">Cells that look like spreadsheet formulas are neutralized for safety.</p>
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
