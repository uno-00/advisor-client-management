import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { UiProvider } from '@/context/UiContext';
import { mockApi } from '@/services/adapters/mock';
import { resetStore } from '@/services/adapters/mock/store';
import { formatPeso } from '@/lib/money';
import { setClock } from '@/lib/manila';
import DashboardPage from './DashboardPage';

const SLOW = { timeout: 5000 };

function renderDashboard() {
  return render(
    <Providers>
      <UiProvider>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </UiProvider>
    </Providers>,
  );
}

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

describe('Dashboard page (real providers + mock API)', () => {
  it('greets the advisor and shows the six KPI cards from the API', async () => {
    renderDashboard();
    expect(await screen.findByRole('heading', { name: /good (morning|afternoon|evening), danina/i }, SLOW)).toBeInTheDocument();

    for (const label of ['Total Clients', 'Active Policies', 'Total Premiums', 'Overdue Payments', 'Upcoming Birthdays', 'Tasks & Follow-ups']) {
      expect(await screen.findByText(label, {}, SLOW)).toBeInTheDocument();
    }
    // Removed at the advisor's request.
    for (const label of ['Pending Payments', 'Upcoming Renewals', 'Sales Performance']) expect(screen.queryByText(label)).not.toBeInTheDocument();
  });

  it('KPI values equal what the API reports (no hardcoded figures)', async () => {
    const summary = await mockApi.dashboard.summary();
    renderDashboard();
    const clientsCard = (await screen.findByText('Total Clients', {}, SLOW)).closest('a')!;
    expect(within(clientsCard).getByText(String(summary.totalClients.value))).toBeInTheDocument();
    const overdueCard = screen.getByText('Overdue Payments').closest('a')!;
    expect(within(overdueCard).getByText(String(summary.overduePayments.count))).toBeInTheDocument();
    expect(within(overdueCard).getByText(new RegExp(formatPeso(summary.overduePayments.amountCents).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(overdueCard).toHaveAttribute('href', '/payments?status=overdue');
  });

  it('completing a task from Today\'s Tasks works and confirms with a toast', async () => {
    renderDashboard();
    const panel = (await screen.findByRole('heading', { name: "Today's Tasks" }, SLOW)).closest('div.rounded-2xl')!;
    const boxes = await within(panel as HTMLElement).findAllByRole('checkbox', {}, SLOW);
    const pending = boxes.find((b) => b.getAttribute('aria-checked') === 'false')!;
    await userEvent.click(pending);
    expect(await screen.findByText('Task completed', {}, SLOW)).toBeInTheDocument();
  });

  it('preparing a premium reminder creates a draft awaiting approval — it never sends', async () => {
    const before = (await mockApi.system.status()).pendingApprovals;
    renderDashboard();
    const buttons = await screen.findAllByRole('button', { name: /prepare a reminder draft for/i }, SLOW);
    await userEvent.click(buttons[0]);

    expect(await screen.findByText('Reminder draft prepared', {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText(/will not be sent until you approve/i)).toBeInTheDocument();
    expect((await mockApi.system.status()).pendingApprovals).toBe(before + 1);
    // The row now reads as drafted and cannot be drafted twice.
    expect(await screen.findByRole('button', { name: /awaiting your approval/i }, SLOW)).toBeDisabled();
  });
});
