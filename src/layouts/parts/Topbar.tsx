import { useRef, useState } from 'react';
import { CalendarPlus, ChevronDown, ListPlus, Menu, Plus, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useClickOutside } from '@/hooks/useClickOutside';
import { GlobalSearch } from './GlobalSearch';
import { NotificationsMenu } from './NotificationsMenu';
import { ProfileMenu } from './ProfileMenu';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import type { QuickAddKind } from './QuickAddModal';

interface TopbarProps {
  onOpenMobileNav: () => void;
  onQuickAdd: (kind: QuickAddKind) => void;
  onLogout: () => void;
}

const quickItems: { kind: QuickAddKind; label: string; desc: string; icon: typeof UserPlus }[] = [
  { kind: 'client', label: 'New client', desc: 'Client or prospect profile', icon: UserPlus },
  { kind: 'task', label: 'New task', desc: 'Follow-up or reminder', icon: ListPlus },
  { kind: 'event', label: 'New appointment', desc: 'Meeting, review or delivery', icon: CalendarPlus },
];

export function Topbar({ onOpenMobileNav, onQuickAdd, onLogout }: TopbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setMenuOpen(false), menuOpen);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur-md sm:px-6">
      <button
        onClick={onOpenMobileNav}
        className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
        aria-label="Open navigation"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="min-w-0 flex-1">
        <GlobalSearch />
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <div ref={ref} className="relative">
          <Button variant="gold" size="sm" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-label="Quick Add" className="h-9 gap-1.5 rounded-full px-2.5 text-[13px] shadow-none sm:px-3.5">
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Quick Add</span>
            <ChevronDown className={`hidden h-3.5 w-3.5 opacity-80 transition-transform sm:block ${menuOpen ? 'rotate-180' : ''}`} />
          </Button>
          {menuOpen && (
            <div className="absolute right-0 top-11 z-40 w-64 overflow-hidden rounded-xl border border-line bg-surface py-1.5 shadow-pop animate-pop-in">
              {quickItems.map(({ kind, label, desc, icon: Icon }) => (
                <button
                  key={kind}
                  onClick={() => {
                    setMenuOpen(false);
                    onQuickAdd(kind);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-50 text-navy-600">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-slate-800">{label}</span>
                    <span className="block text-xs text-slate-500">{desc}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <ThemeToggle />
        <NotificationsMenu />
        <div className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <ProfileMenu onLogout={onLogout} />
      </div>
    </header>
  );
}
