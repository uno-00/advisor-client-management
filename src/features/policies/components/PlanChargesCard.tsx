// Settings → estimated monthly charges per plan (cost of insurance, policy fee, rider charges) for the fund value
// projection. Used until a client has two Policy Information Reports; then the client's own charges are worked out.
import { useEffect, useState } from 'react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { useToast } from '@/context/ToastContext';
import { useUpdatePlanCharges } from '@/features/modules/hooks';
import { isApiError, userMessage } from '@/services';
import { centsToPesos, pesosToCents } from '@/lib/money';
import type { AdvisorSettings, PlanCharge } from '@/types/modules';

type Row = { plan: string; type: PlanCharge['type']; value: string };

const toRow = (c: PlanCharge): Row => ({ plan: c.plan, type: c.type, value: c.type === 'monthly_amount' ? centsToPesos(c.value) : c.type === 'pct_premium' ? String(c.value) : '' });

export function PlanChargesCard({ settings }: { settings: AdvisorSettings }) {
  const toast = useToast();
  const save = useUpdatePlanCharges();
  const [rows, setRows] = useState<Row[]>(() => (settings.planCharges ?? []).map(toRow));
  const [errors, setErrors] = useState<Record<number, string>>({});
  useEffect(() => setRows((settings.planCharges ?? []).map(toRow)), [settings.planCharges]);

  if (!settings.planCharges?.length) return null;

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const submit = async () => {
    const e: Record<number, string> = {};
    const payload: PlanCharge[] = rows.map((r, i) => {
      if (r.type === 'none') return { plan: r.plan, type: 'none', value: 0 };
      if (r.type === 'pct_premium') {
        const v = Number(r.value);
        if (r.value.trim() === '' || !Number.isFinite(v) || v < 0 || v > 100) e[i] = 'Use a percentage from 0 to 100';
        return { plan: r.plan, type: 'pct_premium', value: v };
      }
      const cents = pesosToCents(r.value);
      if (cents === null || cents < 0) e[i] = 'Enter an amount, e.g. 500.00';
      return { plan: r.plan, type: 'monthly_amount', value: cents ?? 0 };
    });
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync(payload);
      toast({ kind: 'success', title: 'Charges saved', description: 'Fund value projections now deduct them.' });
    } catch (err) {
      if (isApiError(err) && err.isValidation) {
        const mapped: Record<number, string> = {};
        Object.entries(err.errors).forEach(([k, m]) => {
          const i = Number(k.split('.')[1]);
          if (Number.isInteger(i)) mapped[i] = m[0];
        });
        setErrors(mapped);
      } else toast({ kind: 'error', title: 'Could not save the charges', description: userMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader
        title="Fund projection charges"
        subtitle="Estimated monthly charges (cost of insurance, policy fee, riders) for plans without contract details. PRULink Assurance Account Plus and Elite Protector 10 use their contracts. Once a client has two Policy Information Reports, the client's own charges are worked out from the reports."
      />
      <CardBody className="space-y-3">
        {rows.map((r, i) => (
          <div key={r.plan} className="grid items-start gap-3 sm:grid-cols-[1fr_220px_160px]">
            <p className="pt-7 text-sm font-medium text-slate-800">{r.plan}</p>
            <Field label="Charge" htmlFor={`charge-type-${i}`}>
              <Select id={`charge-type-${i}`} value={r.type} onChange={(e) => set(i, { type: e.target.value as Row['type'], value: '' })}>
                <option value="none">Not set (no deduction)</option>
                <option value="pct_premium">% of the annual premium</option>
                <option value="monthly_amount">Fixed amount a month</option>
              </Select>
            </Field>
            <Field label={r.type === 'pct_premium' ? '% a year' : r.type === 'monthly_amount' ? '₱ a month' : 'Value'} htmlFor={`charge-value-${i}`} error={errors[i]}>
              <Input id={`charge-value-${i}`} inputMode="decimal" disabled={r.type === 'none'} value={r.value} placeholder={r.type === 'pct_premium' ? 'e.g. 25' : r.type === 'monthly_amount' ? 'e.g. 800.00' : ''} onChange={(e) => set(i, { value: e.target.value })} error={errors[i]} />
            </Field>
          </div>
        ))}
        <div className="flex justify-end pt-1">
          <Button loading={save.isPending} onClick={() => void submit()}>Save charges</Button>
        </div>
      </CardBody>
    </Card>
  );
}
