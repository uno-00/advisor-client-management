// "Insert Calendly link": puts the advisor's Calendly scheduling link (Settings → Profile) into the message, so the
// client can pick a schedule. Without a saved link it says where to add one.
import { Link } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useSettings } from '@/features/modules/hooks';
import { withCalendly } from '@/lib/calendly';
import { cn } from '@/lib/utils';

/** `compact`: a small toolbar button (chat composer); shows nothing until a link is saved. */
export function InsertCalendlyLink({ body, onChange, className, compact }: { body: string; onChange: (next: string) => void; className?: string; compact?: boolean }) {
  const { data: settings } = useSettings();
  const url = settings?.profile.calendlyUrl;
  if (!settings || (compact && !url)) return null;
  if (!url) {
    return (
      <p className={cn('text-xs text-slate-500', className)}>
        <CalendarClock className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
        Let clients book a time: add your Calendly link in <Link to="/settings" className="font-medium text-navy-600 hover:underline">Settings → Profile</Link>.
      </p>
    );
  }
  const added = body.includes(url);
  if (compact) {
    return (
      <Button type="button" variant="ghost" size="sm" leftIcon={<CalendarClock className="h-4 w-4" />} disabled={added} onClick={() => onChange(withCalendly(body, url))} aria-label="Insert Calendly link" title={url}>
        <span className="hidden sm:inline">Calendly</span>
      </Button>
    );
  }
  return (
    <Button type="button" size="sm" variant="secondary" className={className} leftIcon={<CalendarClock className="h-3.5 w-3.5" />} disabled={added} onClick={() => onChange(withCalendly(body, url))} title={url}>
      {added ? 'Calendly link added' : 'Insert Calendly link'}
    </Button>
  );
}
