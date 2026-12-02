import { Fragment } from 'react';
import { NavLink } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { navSections } from '@/config/navigation';
import { useSystemStatus } from '@/hooks/useSystemStatus';
import { cn } from '@/lib/utils';
import pruLifeMark from '@/assets/prulife-mark.png';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

/** Logo + name. Uses theme text colors, so it works in dark and light mode. */
export function BrandMark({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {/* Pru Life UK logo on a white tile, so its red and grey read well in dark and light mode. */}
      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-sm ring-1 ring-line">
        <img src={pruLifeMark} alt="" aria-hidden className="h-full w-full object-contain" />
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">AdvisorDesk</p>
          <p className="truncate text-[11px] text-slate-500">Financial Advisor CRM</p>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const { data: system } = useSystemStatus();
  const badges = { lapses: system?.anticipatedLapses ?? 0, tasks: system?.tasksDue ?? 0, approvals: system?.pendingApprovals ?? 0, messages: system?.unreadReplies ?? 0 };

  const content = (isMobile: boolean) => {
    const compact = collapsed && !isMobile;
    return (
      <div className="flex h-full flex-col border-r border-line bg-sidebar text-slate-700">
        <div className={cn('flex h-16 items-center border-b border-line', compact ? 'justify-center px-2' : 'justify-between px-5')}>
          <BrandMark compact={compact} />
          {isMobile && (
            <button onClick={onCloseMobile} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main">
          {navSections.map((section) => (
            <div key={section.title}>
              {!compact ? (
                <p className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{section.title}</p>
              ) : (
                <div className="mx-auto mb-2 h-px w-6 bg-line" />
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const badge = item.badgeKey ? badges[item.badgeKey] : 0;
                  return (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        onClick={isMobile ? onCloseMobile : undefined}
                        title={compact ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            'group relative flex items-center gap-3 rounded-lg text-[13.5px] font-medium transition-colors',
                            compact ? 'h-10 justify-center' : 'min-h-9 px-3 py-2',
                            isActive ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gold-500" />}
                            <Icon className={cn('h-[18px] w-[18px] shrink-0', isActive ? 'text-gold-600' : 'text-slate-400 group-hover:text-slate-700')} />
                            {/* Long labels (Appointments/Meetings/Consultation) wrap after a slash instead of being cut off. */}
                            {!compact && <span className="min-w-0 leading-snug">{item.label.split('/').map((part, i, all) => <Fragment key={part}>{part}{i < all.length - 1 && <>/<wbr /></>}</Fragment>)}</span>}
                            {badge > 0 &&
                              (compact ? (
                                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-gold-500" />
                              ) : (
                                <span className="ml-auto rounded-full bg-gold-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-gold-600">{badge}</span>
                              ))}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {!isMobile && (
          <div className="border-t border-line p-3">
            <button
              onClick={onToggleCollapse}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg h-9 text-[13px] text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer',
                compact ? 'justify-center' : 'px-3',
              )}
              aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {compact ? <ChevronsRight className="h-[18px] w-[18px]" /> : <ChevronsLeft className="h-[18px] w-[18px]" />}
              {!compact && 'Collapse'}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <aside className={cn('hidden lg:block fixed inset-y-0 left-0 z-30 transition-[width] duration-200', collapsed ? 'w-[72px]' : 'w-64')}>
        {content(false)}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-navy-950/50 animate-fade-in" onClick={onCloseMobile} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-up shadow-pop">{content(true)}</div>
        </div>
      )}
    </>
  );
}
