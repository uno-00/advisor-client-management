import { AlertCircle, AlertTriangle, CheckCircle2, CircleDashed, Clock, Info } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';

const toneIcon: Record<BadgeTone, typeof Info> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
  navy: Clock,
  gold: Info,
  neutral: CircleDashed,
};

/** Status is never conveyed by colour alone (NFR-ACC-03): every badge carries an icon and a text label. */
export function StatusBadge({ tone, label }: { tone: BadgeTone; label: string }) {
  const Icon = toneIcon[tone];
  return (
    <Badge tone={tone} icon={<Icon className="h-3 w-3" aria-hidden />}>
      {label}
    </Badge>
  );
}
