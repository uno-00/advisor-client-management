import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartAnimate, useChartTheme } from '@/config/chartTheme';
import { formatPeso, formatPesoCompact } from '@/lib/money';
import { formatNumber } from '@/lib/utils';
import type { ProductType } from '@/types/domain';
import type { ClientGrowthPoint, MonthlySalesPoint, PolicyDistributionSlice, TaskCompletionPoint } from '@/types/dashboard';
import { ChartCard, ChartTooltip } from './ChartParts';

// Fixed categorical order (validated palette): red, blue, gold, teal. Colour follows the entity, never its rank.

interface ChartProps<T> {
  data?: T[];
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
}

/* ---------- Client Growth ---------- */
export function ClientGrowthChart({ data = [], loading, error, onRetry }: ChartProps<ClientGrowthPoint>) {
  const { seriesColors, otherColor, chartSurface, chartAxis, chartGrid, chartCursor } = useChartTheme();
  const [red] = seriesColors;
  return (
    <ChartCard
      title="Client Growth"
      subtitle="Total clients, last 12 months"
      loading={loading}
      error={error}
      onRetry={onRetry}
      table={{ head: ['Month', 'New', 'Total'], rows: data.map((d) => [d.month, d.newClients, d.totalClients]) }}
      chart={
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={red} stopOpacity={0.18} />
                <stop offset="100%" stopColor={red} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} {...chartGrid} />
            <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: chartAxis.stroke }} tick={chartAxis.tick} />
            <YAxis domain={['dataMin - 5', 'dataMax + 5']} allowDecimals={false} tickLine={false} axisLine={false} tick={chartAxis.tick} width={44} />
            <Tooltip
              cursor={{ stroke: chartCursor.stroke }}
              content={({ active, payload, label }) => {
                const p = payload?.[0]?.payload as ClientGrowthPoint | undefined;
                return <ChartTooltip active={active} label={label} rows={p ? [{ name: 'Total clients', value: formatNumber(p.totalClients), color: red }, { name: 'New this month', value: `+${p.newClients}`, color: otherColor }] : []} />;
              }}
            />
            <Area isAnimationActive={chartAnimate} type="monotone" dataKey="totalClients" fill="url(#growthFill)" stroke="none" />
            <Line isAnimationActive={chartAnimate} type="monotone" dataKey="totalClients" stroke={red} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: chartSurface, strokeWidth: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
      }
    />
  );
}

/* ---------- Policy Distribution ---------- */

export function PolicyDistributionChart({ data = [], loading, error, onRetry }: ChartProps<PolicyDistributionSlice>) {
  const { seriesColors, otherColor, chartSurface } = useChartTheme();
  const [red, blue, gold, teal] = seriesColors;
  const typeColor: Record<ProductType, string> = { life: red, investment_linked: blue, health: gold, education: teal, other: otherColor };
  const total = data.reduce((s, d) => s + d.count, 0);
  return (
    <ChartCard
      title="Policy Distribution"
      subtitle={`${formatNumber(total)} active policies by type`}
      loading={loading}
      error={error}
      onRetry={onRetry}
      legend={data.map((d) => ({ label: d.label, color: typeColor[d.type] }))}
      height={240}
      table={{ head: ['Type', 'Policies', 'Share'], rows: data.map((d) => [d.label, d.count, `${total ? ((d.count / total) * 100).toFixed(1) : 0}%`]) }}
      chart={
        <div className="relative h-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie isAnimationActive={chartAnimate} data={data} dataKey="count" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke={chartSurface} strokeWidth={2} cornerRadius={4}>
                {data.map((d) => (
                  <Cell key={d.type} fill={typeColor[d.type]} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  const p = payload?.[0]?.payload as PolicyDistributionSlice | undefined;
                  return <ChartTooltip active={active} label={p?.label} rows={p ? [{ name: 'Policies', value: `${p.count} (${total ? Math.round((p.count / total) * 100) : 0}%)`, color: typeColor[p.type] }] : []} />;
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold tabular-nums text-slate-900">{formatNumber(total)}</span>
            <span className="text-[11px] text-slate-500">policies</span>
          </div>
        </div>
      }
    />
  );
}

/* ---------- Monthly Sales vs target ---------- */
export function MonthlySalesChart({ data = [], loading, error, onRetry }: ChartProps<MonthlySalesPoint>) {
  const { seriesColors, chartSurface, chartAxis, chartGrid } = useChartTheme();
  const [red, blue] = seriesColors;
  return (
    <ChartCard
      title="Monthly Sales Performance"
      subtitle="Annualized premium issued vs. target"
      loading={loading}
      error={error}
      onRetry={onRetry}
      legend={[
        { label: 'APE issued', color: red },
        { label: 'Target', color: blue, dashed: true },
      ]}
      table={{ head: ['Month', 'APE issued', 'Target'], rows: data.map((d) => [d.month, formatPeso(d.apeCents), formatPeso(d.targetCents)]) }}
      chart={
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
            <CartesianGrid vertical={false} {...chartGrid} />
            <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: chartAxis.stroke }} tick={chartAxis.tick} />
            <YAxis tickFormatter={(v: number) => formatPesoCompact(v)} tickLine={false} axisLine={false} tick={chartAxis.tick} width={64} />
            <Tooltip
              cursor={{ fill: 'rgba(200,16,46,0.05)' }}
              content={({ active, payload, label }) => {
                const p = payload?.[0]?.payload as MonthlySalesPoint | undefined;
                return <ChartTooltip active={active} label={label} rows={p ? [{ name: 'APE issued', value: formatPeso(p.apeCents), color: red }, { name: 'Target', value: formatPeso(p.targetCents), color: blue }] : []} />;
              }}
            />
            <Bar isAnimationActive={chartAnimate} dataKey="apeCents" fill={red} radius={[4, 4, 0, 0]} maxBarSize={36} />
            <Line isAnimationActive={chartAnimate} type="monotone" dataKey="targetCents" stroke={blue} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3, fill: blue, stroke: chartSurface, strokeWidth: 1.5 }} />
          </ComposedChart>
        </ResponsiveContainer>
      }
    />
  );
}

/* ---------- Task Completion ---------- */
export function TaskCompletionChart({ data = [], loading, error, onRetry }: ChartProps<TaskCompletionPoint>) {
  const { seriesColors, otherColor, chartSurface, chartAxis, chartGrid } = useChartTheme();
  const [, , , teal] = seriesColors;
  const done = data.reduce((s, d) => s + d.completed, 0);
  const total = data.reduce((s, d) => s + d.completed + d.pending, 0);
  return (
    <ChartCard
      title="Task Completion Overview"
      subtitle={total ? `${Math.round((done / total) * 100)}% completed over the last 4 weeks` : 'No tasks in the last 4 weeks'}
      loading={loading}
      error={error}
      onRetry={onRetry}
      legend={[
        { label: 'Completed', color: teal },
        { label: 'Not completed', color: otherColor },
      ]}
      table={{ head: ['Week', 'Completed', 'Not completed'], rows: data.map((d) => [d.week, d.completed, d.pending]) }}
      chart={
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} {...chartGrid} />
            <XAxis dataKey="week" tickLine={false} axisLine={{ stroke: chartAxis.stroke }} tick={chartAxis.tick} />
            <YAxis tickLine={false} axisLine={false} tick={chartAxis.tick} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: 'rgba(200,16,46,0.05)' }}
              content={({ active, payload, label }) => {
                const p = payload?.[0]?.payload as TaskCompletionPoint | undefined;
                return <ChartTooltip active={active} label={label} rows={p ? [{ name: 'Completed', value: String(p.completed), color: teal }, { name: 'Not completed', value: String(p.pending), color: otherColor }] : []} />;
              }}
            />
            {/* 2px white stroke = surface gap between stacked segments */}
            <Bar isAnimationActive={chartAnimate} dataKey="completed" stackId="t" fill={teal} stroke={chartSurface} strokeWidth={2} maxBarSize={44} />
            <Bar isAnimationActive={chartAnimate} dataKey="pending" stackId="t" fill={otherColor} stroke={chartSurface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      }
    />
  );
}
