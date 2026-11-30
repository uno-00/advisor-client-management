import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, CircleHelp, LogOut, Settings, UserRound } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import advisorPhoto from '@/assets/advisor-avatar.jpg';
import { useAuth } from '@/context/AuthContext';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useToast } from '@/context/ToastContext';

export function ProfileMenu({ onLogout }: { onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  useClickOutside(ref, () => setOpen(false), open);

  if (!user) return null;

  const items = [
    { label: 'My Profile', icon: UserRound, onClick: () => navigate('/settings') },
    { label: 'Settings', icon: Settings, onClick: () => navigate('/settings') },
    { label: 'Help & Support', icon: CircleHelp, onClick: () => toast({ kind: 'info', title: 'Help center', description: 'Support docs will be available in a later release.' }) },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2.5 hover:bg-slate-100 cursor-pointer"
        aria-expanded={open}
        aria-label="Open profile menu"
      >
        <Avatar name={user.name} src={advisorPhoto} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-semibold text-slate-800">{user.name}</span>
          <span className="block text-[11px] text-slate-500">{user.role}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-40 w-64 overflow-hidden rounded-xl border border-line bg-surface shadow-pop animate-pop-in">
          <div className="border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            <p className="mt-1.5 inline-block rounded-md bg-gold-50 px-1.5 py-0.5 text-[11px] font-medium text-gold-600">Agent code {user.agentCode}</p>
          </div>
          <div className="py-1.5">
            {items.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Icon className="h-4 w-4 text-slate-400" /> {label}
              </button>
            ))}
          </div>
          <div className="border-t border-line py-1.5">
            <button
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <LogOut className="h-4 w-4" /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
