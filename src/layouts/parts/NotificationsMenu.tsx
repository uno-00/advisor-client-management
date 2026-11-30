import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bell, Cake, CheckCheck, CircleDollarSign, ListChecks, Sparkles, X } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useDismissNotification, useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from '@/features/notifications/hooks';
import { cn, timeAgo } from '@/lib/utils';
import type { Notification } from '@/types';

const kindStyle: Record<Notification['kind'], { icon: typeof Bell; cls: string }> = {
  lapse: { icon: AlertTriangle, cls: 'bg-red-50 text-red-600' },
  birthday: { icon: Cake, cls: 'bg-gold-50 text-gold-600' },
  task: { icon: ListChecks, cls: 'bg-navy-50 text-navy-600' },
  payment: { icon: CircleDollarSign, cls: 'bg-emerald-50 text-emerald-600' },
  system: { icon: Sparkles, cls: 'bg-slate-100 text-slate-600' },
};

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { data: notifications = [], isError } = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const dismiss = useDismissNotification();
  useClickOutside(ref, () => setOpen(false), open);

  const unread = notifications.filter((n) => !n.read).length;
  const list = tab === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-surface">{unread}</span>
        )}
      </button>

      {open && (
        <div className="fixed left-3 right-3 top-16 z-40 overflow-hidden rounded-xl border border-line bg-surface shadow-pop animate-pop-in sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            <button
              onClick={() => markAll.mutate(undefined)}
              disabled={!unread || markAll.isPending}
              className="flex items-center gap-1 text-xs font-medium text-navy-600 hover:text-navy-800 disabled:cursor-default disabled:text-slate-300 cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          </div>
          <div className="flex gap-1 border-b border-line px-3 py-2">
            {(['all', 'unread'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn('rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer', tab === t ? 'bg-navy-50 text-navy-700' : 'text-slate-500 hover:text-slate-800')}
              >
                {t} {t === 'unread' && unread > 0 && `(${unread})`}
              </button>
            ))}
          </div>
          <ul className="max-h-96 divide-y divide-line overflow-y-auto">
            {isError && <li className="px-4 py-8 text-center text-sm text-slate-500">Couldn't load notifications.</li>}
            {!isError && list.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">You're all caught up.</li>}
            {list.map((n) => {
              const { icon: Icon, cls } = kindStyle[n.kind];
              return (
                <li key={n.id} className={cn('group relative flex gap-3 px-4 py-3 hover:bg-slate-50', !n.read && 'bg-navy-50/40')}>
                  <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', cls)}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <button
                    className="min-w-0 flex-1 text-left cursor-pointer"
                    onClick={() => {
                      markRead.mutate(n.id);
                      setOpen(false);
                      if (n.href) navigate(n.href);
                    }}
                  >
                    <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                      {n.title}
                      {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-navy-500" aria-label="unread" />}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">{n.description}</p>
                    <p className="mt-1 text-[11px] text-slate-400">{timeAgo(n.timestamp)}</p>
                  </button>
                  <button
                    onClick={() => dismiss.mutate(n.id)}
                    className="absolute right-3 top-3 rounded p-0.5 text-slate-300 opacity-0 hover:text-slate-600 focus:opacity-100 group-hover:opacity-100 cursor-pointer"
                    aria-label={`Dismiss "${n.title}"`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
