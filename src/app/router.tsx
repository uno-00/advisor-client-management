import { lazy } from 'react';
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom';
import { AppLayout } from '@/layouts/AppLayout';
import { UiProvider } from '@/context/UiContext';
import { useAuth } from '@/context/AuthContext';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Skeleton } from '@/components/ui/Feedback';

const LoginPage = lazy(() => import('@/pages/LoginPage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));
const ClientsPage = lazy(() => import('@/pages/ClientsPage'));
const ClientProfilePage = lazy(() => import('@/pages/ClientProfilePage'));
const PoliciesPage = lazy(() => import('@/pages/PoliciesPage'));
const FundPricesPage = lazy(() => import('@/pages/FundPricesPage'));
const PolicyDetailPage = lazy(() => import('@/pages/PolicyDetailPage'));
const PaymentsPage = lazy(() => import('@/pages/PaymentsPage'));
const CelebrationsPage = lazy(() => import('@/pages/CelebrationsPage'));
const LapsesPage = lazy(() => import('@/pages/LapsesPage'));
const AppointmentsPage = lazy(() => import('@/pages/AppointmentsPage'));
const AfterSalesPage = lazy(() => import('@/pages/AfterSalesPage'));
const NewBusinessPage = lazy(() => import('@/pages/NewBusinessPage'));
const PipelinePage = lazy(() => import('@/pages/PipelinePage'));
const TasksPage = lazy(() => import('@/pages/TasksPage'));
const CalendarPage = lazy(() => import('@/pages/CalendarPage'));
const EmailCenterPage = lazy(() => import('@/pages/EmailCenterPage'));
const MessagesPage = lazy(() => import('@/pages/MessagesPage'));
const ReportsPage = lazy(() => import('@/pages/ReportsPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading">
      <Skeleton className="h-10 w-40" />
    </div>
  );
}

/** Waits for the session check, then redirects guests to /login?next=… */
function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <FullScreenLoader />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return (
    <UiProvider>
      <AppLayout />
    </UiProvider>
  );
}

function RouteError() {
  return <ErrorState title="Something went wrong" description="Reload the page. If it keeps happening, your data is still safe." onRetry={() => window.location.reload()} />;
}

/** Every sidebar module has a real page now. Paths match config/navigation.ts. */
export const appRoutes = [
  { path: '/dashboard', element: <DashboardPage /> },
  { path: '/clients', element: <ClientsPage /> },
  { path: '/clients/:id', element: <ClientProfilePage /> },
  { path: '/policies', element: <PoliciesPage /> },
  { path: '/policies/:id', element: <PolicyDetailPage /> },
  { path: '/payments', element: <PaymentsPage /> },
  { path: '/birthdays', element: <CelebrationsPage /> },
  { path: '/lapses', element: <LapsesPage /> },
  { path: '/appointments', element: <AppointmentsPage /> },
  // Old pages: Policy Review is Appointments/Meetings/Consultation now; Policy Delivery is part of After Sales.
  { path: '/policy-review', element: <Navigate to="/appointments" replace /> },
  { path: '/policy-delivery', element: <Navigate to="/after-sales" replace /> },
  { path: '/fund-prices', element: <FundPricesPage /> },
  { path: '/after-sales', element: <AfterSalesPage /> },
  { path: '/new-business', element: <NewBusinessPage /> },
  { path: '/pipeline', element: <PipelinePage /> },
  { path: '/calendar', element: <CalendarPage /> },
  { path: '/tasks', element: <TasksPage /> },
  { path: '/messages', element: <MessagesPage /> },
  { path: '/email', element: <EmailCenterPage /> },
  { path: '/reports', element: <ReportsPage /> },
  { path: '/settings', element: <SettingsPage /> },
  { path: '/settings/:section', element: <SettingsPage /> },
];

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [{ index: true, element: <Navigate to="/dashboard" replace /> }, ...appRoutes, { path: '*', element: <NotFoundPage /> }],
  },
]);
