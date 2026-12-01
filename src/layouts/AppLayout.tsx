import { Suspense, useCallback, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { Sidebar } from './parts/Sidebar';
import { Topbar } from './parts/Topbar';
import { Banners } from './parts/Banners';
import { QuickAddModal } from './parts/QuickAddModal';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Feedback';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { useAuth } from '@/context/AuthContext';
import { useUi } from '@/context/UiContext';
import { cn } from '@/lib/utils';

function PageFallback() {
  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function AppLayout() {
  const ui = useUi();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const closeLogout = useCallback(() => setLogoutOpen(false), []);

  const confirmLogout = async () => {
    setLoggingOut(true);
    await logout();
    setLoggingOut(false);
    setLogoutOpen(false);
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-pop">
        Skip to content
      </a>
      <Sidebar collapsed={ui.sidebarCollapsed} onToggleCollapse={ui.toggleSidebar} mobileOpen={ui.mobileNavOpen} onCloseMobile={ui.closeMobileNav} />
      <div className={cn('flex min-h-screen flex-col transition-[padding] duration-200', ui.sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <Topbar onOpenMobileNav={ui.openMobileNav} onQuickAdd={ui.openQuickAdd} onLogout={() => setLogoutOpen(true)} />
        <Banners />
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <ErrorBoundary>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        <footer className="px-4 pb-6 text-center text-[11px] text-slate-400 sm:px-6">
          AdvisorDesk is an independent productivity tool, not an official Pru Life UK system.
        </footer>
      </div>

      <QuickAddModal open={ui.quickAdd.open} initialKind={ui.quickAdd.kind} initialDate={ui.quickAdd.date} onClose={ui.closeQuickAdd} />

      <Modal
        open={logoutOpen}
        onClose={closeLogout}
        size="sm"
        title="Log out of AdvisorDesk?"
        footer={
          <>
            <Button variant="secondary" onClick={closeLogout}>
              Stay signed in
            </Button>
            <Button variant="danger" onClick={confirmLogout} loading={loggingOut} leftIcon={<LogOut className="h-4 w-4" />}>
              Log out
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">You'll need to sign in again to access your clients and policies.</p>
      </Modal>
    </div>
  );
}
