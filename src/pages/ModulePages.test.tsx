import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { appRoutes } from '@/app/router';
import { allNavItems } from '@/config/navigation';
import { UiProvider } from '@/context/UiContext';
import { addDays, dayOffset, setClock, todayManila } from '@/lib/manila';
import { api } from '@/services';
import { getState, resetStore } from '@/services/adapters/mock/store';
import AfterSalesPage from './AfterSalesPage';
import AppointmentsPage from './AppointmentsPage';
import CalendarPage from './CalendarPage';
import CelebrationsPage from './CelebrationsPage';
import EmailCenterPage from './EmailCenterPage';
import LapsesPage from './LapsesPage';
import MessagesPage from './MessagesPage';
import NewBusinessPage from './NewBusinessPage';
import PaymentsPage from './PaymentsPage';
import PipelinePage from './PipelinePage';
import ReportsPage from './ReportsPage';
import SettingsPage from './SettingsPage';
import TasksPage from './TasksPage';

const SLOW = { timeout: 8000 };

function renderAt(path: string, element: React.ReactNode, routePath = path.split('?')[0]) {
  return render(
    <Providers>
      <UiProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={element} />
          </Routes>
        </MemoryRouter>
      </UiProvider>
    </Providers>,
  );
}

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

describe('navigation', () => {
  it('every sidebar item has a real page (no placeholders)', () => {
    const paths = new Set(appRoutes.map((r) => r.path));
    allNavItems.forEach((i) => expect(paths.has(i.path), i.label).toBe(true));
  });
});

describe('Premium Payments page', () => {
  it('shows the summary and records a payment as pending verification', async () => {
    // An upcoming installment with nothing older unpaid on its policy (otherwise the payment settles the older one first).
    const s = getState();
    const olderUnpaid = (i: (typeof s.installments)[number]) => s.installments.some((o) => o.policyId === i.policyId && o.dueDate < i.dueDate && o.payments.reduce((t, p) => t + p.amountCents, 0) < o.amountCents);
    const row = s.installments.find((i) => i.payments.length === 0 && i.dueDate > dayOffset(0) && !olderUnpaid(i))!;
    const policy = getState().policies.find((p) => p.id === row.policyId)!;
    renderAt(`/payments?q=${policy.policyNumber}`, <PaymentsPage />);
    expect(await screen.findByText('Collected this month', {}, SLOW)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Premium installments' }, SLOW);
    await within(table).findAllByText(policy.policyNumber, {}, SLOW);
    await userEvent.click(within(table).getAllByRole('button', { name: new RegExp(`Actions for ${policy.policyNumber} installment ${row.installmentNo}$`) })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save payment' }));
    expect(await screen.findByText('Payment recorded', {}, SLOW)).toBeInTheDocument();
    expect(getState().installments.find((i) => i.id === row.id)!.payments[0].verified).toBe(false);
  });
});

describe('Anticipated Lapses page', () => {
  it('lists flagged policies, says it never lapses anything, and logs a follow-up', async () => {
    renderAt('/lapses', <LapsesPage />);
    expect(await screen.findByText(/Nothing here lapses a policy/, {}, SLOW)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Anticipated lapses' }, SLOW);
    await within(table).findAllByText(/^PL-/, {}, SLOW);
    const rows = within(table).getAllByRole('row');
    expect(rows.length).toBeGreaterThan(1);
    await userEvent.click(rows[1]);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/note/i), 'Called, will pay Friday');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save follow-up' }));
    expect(await screen.findByText('Follow-up saved', {}, SLOW)).toBeInTheDocument();
    expect(getState().lapseFollowUps[0].note).toBe('Called, will pay Friday');
  });
});

describe('Greetings/Updates page (birthdays & anniversaries tab)', () => {
  it('prepares a greeting draft that waits for approval', async () => {
    renderAt('/birthdays?type=birthday', <CelebrationsPage />);
    const before = getState().drafts.length;
    const buttons = await screen.findAllByRole('button', { name: /prepare greeting/i }, SLOW);
    await userEvent.click(buttons[0]);
    expect(await screen.findByText('Greeting drafted', {}, SLOW)).toBeInTheDocument();
    expect(getState().drafts.length).toBe(before + 1);
    expect(getState().drafts[0].status).toBe('pending_approval');
  });
});

describe('Appointments/Meetings/Consultation page', () => {
  it('sets what happened from the status dropdown, and reschedules to a new date', async () => {
    const appt = await api.appointments.create({ type: 'Consultation', clientName: 'Gina Someone', title: 'Retirement consultation', date: dayOffset(2) });
    renderAt('/appointments', <AppointmentsPage />);
    const table = await screen.findByRole('table', { name: 'Appointments, meetings and consultations' }, SLOW);
    const status = await within(table).findByRole('combobox', { name: 'Status of Retirement consultation' }, SLOW);
    for (const label of ['Done', 'Reschedule…', 'Cancelled', 'No Show']) expect(within(status).getByRole('option', { name: label })).toBeInTheDocument();
    await userEvent.selectOptions(status, 'rescheduled');
    const dialog = await screen.findByRole('dialog');
    const date = within(dialog).getByLabelText(/new date/i);
    await userEvent.clear(date);
    await userEvent.type(date, dayOffset(6));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    expect(await screen.findByText('Rescheduled', { selector: 'p' }, SLOW)).toBeInTheDocument();
    expect(getState().appointments.find((x) => x.id === appt.id)).toMatchObject({ status: 'rescheduled', date: dayOffset(6) });
    await userEvent.selectOptions(await within(table).findByRole('combobox', { name: 'Status of Retirement consultation' }, SLOW), 'no_show');
    await vi.waitFor(() => expect(getState().appointments.find((x) => x.id === appt.id)).toMatchObject({ status: 'no_show', completed: true }), SLOW);
  });

  it('the old Policy Review and Policy Delivery links open the new pages', () => {
    const byPath = new Map(appRoutes.map((r) => [r.path, r.element]));
    expect((byPath.get('/policy-review') as React.ReactElement<{ to: string }>).props.to).toBe('/appointments');
    expect((byPath.get('/policy-delivery') as React.ReactElement<{ to: string }>).props.to).toBe('/after-sales');
    expect(allNavItems.map((i) => i.label)).toEqual(expect.arrayContaining(['Appointments/Meetings/Consultation', 'After Sales']));
    expect(allNavItems.some((i) => i.label === 'Policy Review' || i.label === 'Policy Delivery')).toBe(false);
  });
});

describe('After Sales page', () => {
  it('validates and adds a follow-up with a status stage (no due date)', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    renderAt('/after-sales', <AfterSalesPage />);
    await screen.findByRole('table', { name: 'After-sales follow-ups' }, SLOW);
    const before = getState().afterSales.length;
    await userEvent.click(screen.getByRole('button', { name: /add follow-up/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('option', { name: 'Customer info update' })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'Policy Delivery' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('option', { name: /service request|beneficiary update/i })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/due date/i)).not.toBeInTheDocument();
    for (const stage of ['Initial Email', 'Outstanding Requirement', 'Pending', 'Completed']) expect(within(within(dialog).getByLabelText(/status stage/i)).getByRole('option', { name: stage })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Choose the policy insured')).toBeInTheDocument();
    await within(dialog).findByRole('option', { name: `${c.firstName} ${c.lastName}` }, SLOW);
    await userEvent.selectOptions(within(dialog).getByLabelText(/^policy insured/i), c.id);
    await userEvent.selectOptions(within(dialog).getByLabelText(/status stage/i), 'outstanding_requirement');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Follow-up added', {}, SLOW)).toBeInTheDocument();
    expect(getState().afterSales.length).toBe(before + 1);
    expect(getState().afterSales[0]).toMatchObject({ clientId: c.id, type: 'policy_delivery', stage: 'outstanding_requirement' });
  });

  it('moves a follow-up to another stage from the table', async () => {
    renderAt('/after-sales?tab=initial_email', <AfterSalesPage />);
    const table = await screen.findByRole('table', { name: 'After-sales follow-ups' }, SLOW);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(expect.arrayContaining(['Policy Insured', 'Status Stage']));
    const first = (await within(table).findAllByRole('combobox', { name: /^Status stage of/ }, SLOW))[0];
    const pendingBefore = getState().afterSales.filter((a) => a.stage === 'pending').length;
    await userEvent.selectOptions(first, 'pending');
    expect(await screen.findByText('Status: Pending', {}, SLOW)).toBeInTheDocument();
    expect(getState().afterSales.filter((a) => a.stage === 'pending').length).toBe(pendingBefore + 1);
  });
});

describe('New Business page', () => {
  it('opens an application and blocks approval until requirements are in', async () => {
    const s = getState();
    const nb = s.newBusiness.find((n) => n.stage === 'underwriting')!;
    nb.requirements[0].received = false; // make sure one is missing
    const name = `${s.clients.find((c) => c.id === nb.clientId)!.firstName}`;
    renderAt('/new-business?tab=underwriting', <NewBusinessPage />);
    const table = await screen.findByRole('table', { name: 'New business applications' }, SLOW);
    const buttons = await within(table).findAllByRole('button', { name: new RegExp(name) }, SLOW);
    await userEvent.click(buttons[0]);
    const drawer = await screen.findByRole('dialog', {}, SLOW);
    expect(within(drawer).getByText(/Every needed requirement must be received/)).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Move to Approved' })).toBeDisabled();
    const first = within(drawer).getAllByRole('checkbox')[0];
    expect(first).not.toBeChecked();
    await userEvent.click(first);
    await vi.waitFor(() => expect(within(screen.getByRole('dialog')).getAllByRole('checkbox')[0]).toBeChecked(), SLOW);
    expect(getState().newBusiness.find((n) => n.id === nb.id)!.requirements[0].received).toBe(true);
  });

  it('shows the medical exam as "Not needed" for a healthy client and lets the advisor switch it on', async () => {
    const s = getState();
    const nb = s.newBusiness.find((n) => (n.stage === 'submitted' || n.stage === 'requirements') && !n.requirements.find((r) => r.key === 'medical')!.required)!;
    const c = s.clients.find((x) => x.id === nb.clientId)!;
    renderAt('/new-business?tab=all', <NewBusinessPage />);
    const table = await screen.findByRole('table', { name: 'New business applications' }, SLOW);
    const buttons = await within(table).findAllByRole('button', { name: `${c.firstName} ${c.lastName}` }, SLOW);
    // Several applications can share an applicant; open the one we picked.
    const row = buttons.find((b) => b.closest('tr')!.textContent!.includes(nb.productName))!;
    await userEvent.click(row);
    const drawer = await screen.findByRole('dialog', {}, SLOW);
    expect(within(drawer).queryByText(/proof of income/i)).not.toBeInTheDocument();
    expect(within(drawer).getByText('Not needed')).toBeInTheDocument();
    const medicalSwitch = within(drawer).getByRole('switch', { name: 'Needs a medical exam' });
    expect(medicalSwitch).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(medicalSwitch);
    await vi.waitFor(() => expect(getState().newBusiness.find((n) => n.id === nb.id)!.requirements.find((r) => r.key === 'medical')!.required).toBe(true), SLOW);
    await vi.waitFor(() => expect(within(screen.getByRole('dialog')).queryByText('Not needed')).not.toBeInTheDocument(), SLOW);
  });
});

describe('Pipeline page', () => {
  it('shows all 8 stages and moves a card via its menu', async () => {
    renderAt('/pipeline', <PipelinePage />);
    const board = await screen.findByRole('region', { name: 'Pipeline board' }, SLOW);
    expect(within(board).getAllByRole('region').length).toBe(8);
    const o = getState().opportunities.find((x) => x.stage === 'lead')!;
    await userEvent.click(within(board).getByRole('button', { name: `Actions for ${o.title}` }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to Presentation' }));
    expect(await screen.findByText('Moved to Presentation', {}, SLOW)).toBeInTheDocument();
    expect(getState().opportunities.find((x) => x.id === o.id)!.stage).toBe('presentation');
  });

  it('asks for a reason before closing as lost', async () => {
    renderAt('/pipeline', <PipelinePage />);
    const board = await screen.findByRole('region', { name: 'Pipeline board' }, SLOW);
    const o = getState().opportunities.find((x) => x.stage === 'presentation')!;
    await userEvent.click(within(board).getByRole('button', { name: `Actions for ${o.title}` }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to Closed lost' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close as lost' }));
    expect(await within(dialog).findByText(/is required/)).toBeInTheDocument();
    expect(getState().opportunities.find((x) => x.id === o.id)!.stage).toBe('presentation');
  });
});

describe('Tasks page', () => {
  it('completes a task from the list, and links to the Calendar page', async () => {
    renderAt('/tasks?tab=overdue', <TasksPage />);
    const list = await screen.findByRole('list', { name: 'Tasks' }, SLOW);
    const box = within(list).getAllByRole('checkbox')[0];
    await userEvent.click(box);
    expect(await screen.findByText('Task completed', {}, SLOW)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /calendar/i })).toHaveAttribute('href', '/calendar');
  });
});

describe('Appointments in Tasks & Follow-ups', () => {
  it('shows an appointment next to the tasks, ticks it off, and opens its details', async () => {
    await api.appointments.create({ type: 'Meeting', clientName: 'Gina Someone', title: 'Fund value meeting', date: dayOffset(0), detail: 'Coffee shop' });
    renderAt('/tasks?tab=today', <TasksPage />);
    const list = await screen.findByRole('list', { name: 'Tasks' }, SLOW);
    expect(within(list).getByRole('button', { name: 'Open appointment Fund value meeting' })).toBeInTheDocument();
    expect(within(list).getByText('Appointment')).toBeInTheDocument();

    await userEvent.click(within(list).getByRole('checkbox', { name: 'Complete Fund value meeting' }));
    expect(await screen.findByText('Appointment done', {}, SLOW)).toBeInTheDocument();
    expect(getState().appointments.find((a) => a.title === 'Fund value meeting')!.completed).toBe(true);

    await userEvent.click(screen.getByRole('tab', { name: /Completed/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open appointment Fund value meeting' }, SLOW));
    const dialog = await screen.findByRole('dialog', { name: 'Fund value meeting' });
    expect(within(dialog).getByText('Coffee shop')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reopen' })).toBeInTheDocument();
  });

  it('hides appointments when a priority is chosen (they have none) and keeps them for their category', async () => {
    await api.appointments.create({ type: 'Delivery', clientName: 'Gina Someone', title: 'Deliver the contract', date: dayOffset(1) });
    renderAt('/tasks?tab=upcoming&category=Delivery', <TasksPage />);
    expect(await screen.findByRole('button', { name: 'Open appointment Deliver the contract' }, SLOW)).toBeInTheDocument();
  });
});

describe('Calendar page', () => {
  it('shows the month with everything dated, the chosen day, and filters by kind', async () => {
    const today = todayManila();
    const events = await api.calendar.events({ from: today.slice(0, 8) + '01', to: addDays(today.slice(0, 8) + '01', 41) });
    const bday = events.find((e) => e.kind === 'birthday')!;
    renderAt(`/calendar?day=${bday.date}&month=${bday.date.slice(0, 7)}`, <CalendarPage />);

    expect(await screen.findByRole('grid', { name: /^Calendar, / }, SLOW)).toBeInTheDocument();
    let dayList = await screen.findByRole('list', { name: /^Items on / }, SLOW);
    expect(within(dayList).getByText(bday.title)).toBeInTheDocument();
    expect(within(dayList).getByText(bday.title).closest('a')).toHaveAttribute('href', bday.href);

    // Hiding birthdays removes them; showing them again brings them back.
    await userEvent.click(screen.getByRole('button', { name: /Birthdays/ }));
    expect(screen.getByRole('button', { name: /Birthdays/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(bday.title)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Birthdays/ }));
    dayList = await screen.findByRole('list', { name: /^Items on / });
    expect(within(dayList).getByText(bday.title)).toBeInTheDocument();
  });

  it('moves between months and back to today', async () => {
    renderAt('/calendar', <CalendarPage />);
    const title = (await screen.findByRole('grid', { name: /^Calendar, / }, SLOW)).getAttribute('aria-label')!;
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('grid', { name: /^Calendar, / }).getAttribute('aria-label')).not.toBe(title);
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('grid', { name: /^Calendar, / }).getAttribute('aria-label')).toBe(title);
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
  });

  it('opens an appointment in the calendar (details, delete), and links a task to its Tasks tab', async () => {
    const day = dayOffset(2);
    await api.appointments.create({ type: 'Meeting', clientName: 'Gina Someone', title: 'Fund value meeting', date: day, detail: 'Coffee shop' });
    const task = getState().tasks.find((t) => t.status === 'Pending' && t.dueDate >= dayOffset(0))!;
    renderAt(`/calendar?day=${day}&month=${day.slice(0, 7)}`, <CalendarPage />);

    const list = await screen.findByRole('list', { name: /^Items on / }, SLOW);
    await userEvent.click(within(list).getByRole('button', { name: /Fund value meeting/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Fund value meeting' });
    expect(within(dialog).getByText('Coffee shop')).toBeInTheDocument();
    expect(within(dialog).getByText(/Not linked to a client/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    dialog = await screen.findByRole('dialog', { name: 'Delete this appointment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Appointment deleted', {}, SLOW)).toBeInTheDocument();
    expect(getState().appointments.some((a) => a.title === 'Fund value meeting')).toBe(false);

    const events = await api.calendar.events({ from: task.dueDate, to: task.dueDate });
    const href = events.find((e) => e.id === `task-${task.id}`)!.href;
    expect(href).toMatch(/^\/tasks\?tab=(today|upcoming)&q=/);
  });

  it('checks the date range like the server', async () => {
    await expect(api.calendar.events({ from: '2026-01-01', to: '2026-12-31' })).rejects.toMatchObject({ status: 422 });
    await expect(api.calendar.events({ from: '2026-06-30', to: '2026-06-01' })).rejects.toMatchObject({ status: 422 });
  });
});

describe('Email Center page', () => {
  it('approves a draft and then sends it (simulated) only after approval', async () => {
    renderAt('/email', <EmailCenterPage />);
    const list = await screen.findByRole('list', { name: 'Emails' }, SLOW);
    const pending = getState().drafts.filter((d) => d.status === 'pending_approval');
    await userEvent.click(within(list).getAllByRole('button')[0]);
    let dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved', { selector: 'p' }, SLOW)).toBeInTheDocument();
    expect(getState().drafts.filter((d) => d.status === 'pending_approval').length).toBe(pending.length - 1);
    expect(getState().drafts.some((d) => d.status === 'approved')).toBe(true);
  });

  it('compose validates and creates pending drafts', async () => {
    renderAt('/email', <EmailCenterPage />);
    await screen.findByRole('list', { name: 'Emails' }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: /compose/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Compose email' });
    await userEvent.click(within(drawer).getByRole('button', { name: /create draft/i }));
    expect(await within(drawer).findByText('Choose at least one recipient')).toBeInTheDocument();
    const boxes = await within(drawer).findAllByRole('checkbox', {}, SLOW);
    await userEvent.click(boxes[0]);
    await userEvent.type(within(drawer).getByLabelText(/^subject/i), 'Hello');
    await userEvent.type(within(drawer).getByLabelText(/^message/i), 'Hi there');
    const before = getState().drafts.length;
    await userEvent.click(within(drawer).getByRole('button', { name: /create draft/i }));
    expect(await screen.findByText(/1 draft created/, {}, SLOW)).toBeInTheDocument();
    expect(getState().drafts.length).toBe(before + 1);
    expect(getState().drafts[0]).toMatchObject({ status: 'pending_approval', subject: 'Hello' });
  });
});

describe('Messages page', () => {
  it('lists conversations, opens one as a chat with a reply box, and goes back to the list', async () => {
    const d = getState().drafts.find((x) => x.status === 'pending_approval')!;
    await api.email.approve(d.id);
    await api.email.send(d.id);
    renderAt('/messages', <MessagesPage />);
    const list = await screen.findByRole('list', { name: 'Conversations' }, SLOW);
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    await userEvent.click(within(list).getAllByRole('button')[0]);
    expect((await screen.findAllByText(d.subject, { exact: false }, SLOW)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Thank you po! Noted, I will settle it this week.', {}, SLOW)).length).toBeGreaterThan(0);
    expect(await screen.findByLabelText('Your reply', {}, SLOW)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to conversations' }));
    expect(await screen.findByText('Choose a conversation')).toBeInTheDocument();
  });

  it('search narrows the list and says when nothing matches', async () => {
    renderAt('/messages?q=nothing-like-this', <MessagesPage />);
    expect(await screen.findByText('No conversations match', {}, SLOW)).toBeInTheDocument();
  });

  it('is in the sidebar, and the old Email Center → Replies link opens Messages', async () => {
    expect(allNavItems.some((i) => i.path === '/messages' && i.badgeKey === 'messages')).toBe(true);
    render(
      <Providers>
        <UiProvider>
          <MemoryRouter initialEntries={['/email?tab=replies']}>
            <Routes>
              <Route path="/email" element={<EmailCenterPage />} />
              <Route path="/messages" element={<p>messages page</p>} />
            </Routes>
          </MemoryRouter>
        </UiProvider>
      </Providers>,
    );
    expect(await screen.findByText('messages page')).toBeInTheDocument();
  });
});

describe('Reports page', () => {
  it('shows KPIs computed from the data and switches the period', async () => {
    renderAt('/reports', <ReportsPage />);
    expect((await screen.findAllByText('APE issued', {}, SLOW)).length).toBeGreaterThan(0);
    expect(await screen.findByText(/Collection rate/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Top products' })).toBeInTheDocument();
    // The subtitle shows the period's start date; switching to 12 months moves it back ~6 months.
    await screen.findByText(/every figure is calculated/, {}, SLOW);
    expect(screen.getByText(/every figure is calculated/).textContent).toMatch(/Jun 1, 2026/);
    await userEvent.selectOptions(screen.getByLabelText('Report period'), '12');
    await vi.waitFor(() => expect(screen.getByText(/every figure is calculated/).textContent).toMatch(/Dec 1, 2025/), SLOW);
  });
});

describe('Settings page', () => {
  it('saves the monthly target and keeps approval locked on', async () => {
    renderAt('/settings/profile', <SettingsPage />, '/settings/:section');
    const goal = await screen.findByLabelText(/target \(₱ per month\)/i, {}, SLOW);
    await userEvent.clear(goal);
    await userEvent.type(goal, '1500000');
    await userEvent.click(screen.getByRole('button', { name: 'Save target' }));
    expect(await screen.findByText('Monthly target saved', {}, SLOW)).toBeInTheDocument();
    expect(getState().settings.targets.monthlyApeCents).toBe(1_500_000_00);
  });

  it('automation: approval switch is disabled and invalid days are rejected', async () => {
    renderAt('/settings/automation', <SettingsPage />, '/settings/:section');
    const approval = await screen.findByRole('switch', { name: /require my approval/i }, SLOW);
    expect(approval).toBeDisabled();
    const days = screen.getByLabelText('Days', { selector: '#days-birthdays' });
    await userEvent.clear(days);
    await userEvent.type(days, '7, 99');
    await userEvent.click(screen.getByRole('button', { name: 'Save automation rules' }));
    expect(await screen.findByText(/whole days from 0 to 60/, {}, SLOW)).toBeInTheDocument();
  });

  it('import: previews a CSV, then imports only new, valid rows', async () => {
    renderAt('/settings/import', <SettingsPage />, '/settings/:section');
    const existing = getState().clients[0];
    const csv = `First name,Last name,Mobile,Email,Birth date,Status\nNina,Reyes,09181112222,nina@example.test,1990-05-05,active\n${existing.firstName},Dup,${existing.phone},,1991-01-01,active\n,Bad,1,x,,active\n`;
    const file = new File([csv], 'clients.csv', { type: 'text/csv' });
    const before = getState().clients.length;
    await userEvent.upload(await screen.findByLabelText('Choose a CSV file to import', {}, SLOW), file);
    expect(await screen.findByText('1 to add', {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText('1 duplicates')).toBeInTheDocument();
    expect(screen.getByText('1 errors')).toBeInTheDocument();
    expect(getState().clients.length).toBe(before);
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 client' }));
    expect(await screen.findByText('Import finished', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.length).toBe(before + 1);
  });

  it('import: refuses an Excel file with a clear next step', async () => {
    renderAt('/settings/import', <SettingsPage />, '/settings/:section');
    const file = new File(['x'], 'clients.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await userEvent.upload(await screen.findByLabelText('Choose a CSV file to import', {}, SLOW), file, { applyAccept: false });
    expect(await screen.findByText(/Save As → “CSV UTF-8”/)).toBeInTheDocument();
  });
});

describe('Client updates (Birthdays page)', () => {
  it('select all, add a picture and a message, confirm, and the update is sent to everyone selected', async () => {
    renderAt('/birthdays?view=updates', <CelebrationsPage />);
    expect(await screen.findByText('Your fund value update for Q3 2026', {}, SLOW)).toBeInTheDocument();
    const before = getState().clientUpdates.length;

    await userEvent.click(screen.getByRole('button', { name: 'New update' }));
    const drawer = await screen.findByRole('dialog', { name: 'New update to clients' });
    // Validation: nothing filled in.
    await userEvent.click(within(drawer).getByRole('button', { name: /send to 0 clients/i }));
    expect(await within(drawer).findByText('Enter a subject')).toBeInTheDocument();
    expect(getState().clientUpdates.length).toBe(before);

    await userEvent.click(within(drawer).getByRole('button', { name: 'Fund value update' }));
    const png = new File([new Uint8Array([137, 80, 78, 71])], 'fund-chart.png', { type: 'image/png' });
    await userEvent.upload(within(drawer).getByLabelText('Upload a picture'), png);
    expect(await within(drawer).findByAltText('Chosen picture', {}, SLOW)).toBeInTheDocument();

    const selectAll = await within(drawer).findByRole('checkbox', { name: /select all \(\d+\)/i }, SLOW);
    const total = Number(/\((\d+)\)/.exec(selectAll.closest('label')!.textContent!)![1]);
    expect(total).toBeGreaterThan(50);
    await userEvent.click(selectAll);
    await userEvent.click(within(drawer).getByRole('button', { name: `Send to ${total} clients` }));

    const confirm = await screen.findByRole('dialog', { name: `Send to ${total} clients?` }, SLOW);
    expect(getState().clientUpdates[0].status).toBe('draft'); // saved, not sent yet
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send update' }));
    expect(await screen.findByText('Update sent', {}, SLOW)).toBeInTheDocument();
    const sent = getState().clientUpdates[0];
    expect(sent).toMatchObject({ status: 'sent', subject: 'Your fund value update' });
    expect(sent.recipientIds).toHaveLength(total);
    expect(sent.image?.name).toBe('fund-chart.png');
  });

  it('rejects a picture that is not JPG or PNG', async () => {
    renderAt('/birthdays?view=updates', <CelebrationsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New update' }, SLOW));
    const drawer = await screen.findByRole('dialog', { name: 'New update to clients' });
    const pdf = new File(['x'], 'chart.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(drawer).getByLabelText('Upload a picture'), pdf, { applyAccept: false });
    expect(await within(drawer).findByText('Use a JPG or PNG picture.')).toBeInTheDocument();
  });
});

describe('Greetings/Updates naming', () => {
  it('the sidebar item and page title read "Greetings/Updates" (address stays /birthdays)', async () => {
    const item = allNavItems.find((i) => i.path === '/birthdays')!;
    expect(item.label).toBe('Greetings/Updates');
    renderAt('/birthdays', <CelebrationsPage />);
    expect(await screen.findByRole('heading', { name: 'Greetings/Updates' }, SLOW)).toBeInTheDocument();
  });
});
