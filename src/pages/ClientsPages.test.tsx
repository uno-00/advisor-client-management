import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { UiProvider } from '@/context/UiContext';
import { setClock } from '@/lib/manila';
import { mockApi } from '@/services/adapters/mock';
import { getState, resetStore } from '@/services/adapters/mock/store';
import ClientProfilePage from './ClientProfilePage';
import ClientsPage from './ClientsPage';

const SLOW = { timeout: 6000 };

function renderAt(path: string) {
  return render(
    <Providers>
      <UiProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/clients/:id" element={<ClientProfilePage />} />
          </Routes>
        </MemoryRouter>
      </UiProvider>
    </Providers>,
  );
}

const table = () => screen.getByRole('table', { name: 'Clients' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

describe('Clients list', () => {
  it('shows the first page with a correct total and pagination', async () => {
    const total = getState().clients.length;
    renderAt('/clients');
    await within(await screen.findByRole('table', { name: 'Clients' }, SLOW)).findAllByRole('row', {}, SLOW);
    expect(await screen.findByText(`Showing`, { exact: false }, SLOW)).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(25);
    expect(screen.getByLabelText('Previous page')).toBeDisabled();
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toHaveTextContent(`Showing 1–25 of ${total}`);

    await userEvent.click(screen.getByLabelText('Next page'));
    expect(await screen.findByText(/26–50/, {}, SLOW)).toBeInTheDocument();
    expect(screen.getByLabelText('Previous page')).toBeEnabled();
  });

  it('searches as you type and shows an empty state with a way back', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.type(screen.getByLabelText(/search name/i), 'zzzz-nobody');
    expect(await screen.findByText('No clients match your filters', {}, SLOW)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('table', { name: 'Clients' }, SLOW)).toBeInTheDocument();
  });

  it('narrows by a single known client name', async () => {
    const target = getState().clients[40];
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.type(screen.getByLabelText(/search name/i), `${target.firstName} ${target.lastName}`);
    await within(table()).findByText(`${target.firstName} ${target.lastName}`, {}, SLOW);
    expect(bodyRows().length).toBeLessThan(25);
  });

  it('filters by status', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'prospect');
    await within(table()).findAllByText('Prospect', {}, SLOW);
    const statuses = bodyRows().map((r) => within(r).queryByText(/^(Prospect|Active|Inactive)$/)?.textContent);
    expect(new Set(statuses)).toEqual(new Set(['Prospect']));
  });

  it('supports row selection with a bulk action bar', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    const boxes = await within(table()).findAllByRole('checkbox', { name: 'Select row' }, SLOW);
    await userEvent.click(boxes[0]);
    await userEvent.click(boxes[1]);
    const bar = await screen.findByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('2 selected')).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: /clear/i }));
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument();
  });
});

describe('Add client drawer', () => {
  it('shows field-level errors and saves nothing when invalid', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    const before = getState().clients.length;
    await userEvent.click(screen.getByRole('button', { name: /add client/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save client' }));
    expect(await screen.findByText('First name is required')).toBeInTheDocument();
    expect(screen.getByText('Last name is required')).toBeInTheDocument();
    expect(screen.getByText('Provide a mobile number or an email')).toBeInTheDocument();
    expect(getState().clients.length).toBe(before);
  });

  it('warns about a likely duplicate and only creates it when confirmed', async () => {
    const existing = getState().clients[3];
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    const before = getState().clients.length;

    await userEvent.click(screen.getByRole('button', { name: /add client/i }));
    await userEvent.type(await screen.findByLabelText(/first name/i), 'Someone');
    await userEvent.type(screen.getByLabelText(/last name/i), 'Else');
    await userEvent.type(screen.getByLabelText(/mobile number/i), existing.phone);
    await userEvent.click(screen.getByRole('button', { name: 'Save client' }));

    expect(await screen.findByText('Possible duplicate', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.length).toBe(before); // nothing created yet

    await userEvent.click(screen.getByRole('button', { name: 'Create anyway' }));
    expect(await screen.findByText('Prospect added', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.length).toBe(before + 1);
  });
});

describe('Client profile', () => {
  it('shows the client, switches tabs, and saves a note', async () => {
    const c = getState().clients[5];
    renderAt(`/clients/${c.id}`);
    expect(await screen.findByRole('heading', { name: `${c.firstName} ${c.lastName}` }, SLOW)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /notes/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Write something before saving')).toBeInTheDocument(); // validation

    await userEvent.type(screen.getByLabelText('Add a note'), 'Call after the holidays');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Call after the holidays', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.find((x) => x.id === c.id)!.notes[0].body).toBe('Call after the holidays');
  });

  it('rejects an invalid dependent and then records a valid beneficiary', async () => {
    const c = getState().clients.find((x) => x.dependents.length === 0 && x.status === 'active')!;
    renderAt(`/clients/${c.id}?tab=dependents`);
    await screen.findByRole('heading', { name: `${c.firstName} ${c.lastName}` }, SLOW);
    await userEvent.click(await screen.findByRole('button', { name: /^add$/i }, SLOW));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Enter the full name')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/full name/i), 'Jose Reyes');
    await userEvent.click(screen.getByLabelText(/name as a beneficiary/i));
    await userEvent.clear(await screen.findByLabelText(/share/i));
    await userEvent.type(screen.getByLabelText(/share/i), '100');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/Beneficiary · 100%/, {}, SLOW)).toBeInTheDocument();
  });

  it('asks for a second, explicit confirmation before archiving a client with active policies', async () => {
    const s = getState();
    const c = s.clients.find((x) => s.policies.some((p) => p.ownerId === x.id && p.status === 'in_force'))!;
    renderAt(`/clients/${c.id}`);
    await screen.findByRole('heading', { name: `${c.firstName} ${c.lastName}` }, SLOW);

    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /archive client/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    expect(await screen.findByText('This client has active policies', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.find((x) => x.id === c.id)!.archivedAt).toBeUndefined(); // not archived yet

    await userEvent.click(screen.getByRole('button', { name: 'Archive anyway' }));
    expect(await screen.findByText('Client archived', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.find((x) => x.id === c.id)!.archivedAt).toBeTruthy();
  });

  it('converts a prospect to a client', async () => {
    const prospect = getState().clients.find((x) => x.status === 'prospect' && x.birthDate)!;
    renderAt(`/clients/${prospect.id}`);
    await screen.findByRole('heading', { name: `${prospect.firstName} ${prospect.lastName}` }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: /convert to client/i }));
    expect(await screen.findByText('Converted to client', {}, SLOW)).toBeInTheDocument();
    expect((await mockApi.clients.get(prospect.id)).status).toBe('active');
  });

  // Regression: a client whose first policy is older than 2015 (the issue date comes from the policy) could not be
  // edited at all — the hidden issue-year check failed and Save did nothing.
  it('edits sex, civil status and occupation of a client whose first policy is from 2009', async () => {
    const c = getState().clients.find((x) => x.status === 'active' && !x.archivedAt)!;
    c.clientSince = '2009-06-15';
    renderAt(`/clients/${c.id}`);
    await screen.findByRole('heading', { name: `${c.firstName} ${c.lastName}` }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: 'Edit personal information' }));
    const drawer = await screen.findByRole('dialog', { name: `Edit ${c.firstName} ${c.lastName}` });
    expect(within(drawer).queryByLabelText(/monthly income/i)).not.toBeInTheDocument();
    expect((within(drawer).getByLabelText(/issue year/i) as HTMLSelectElement).value).toBe('2009');

    await userEvent.selectOptions(within(drawer).getByLabelText('Sex'), 'female');
    await userEvent.selectOptions(within(drawer).getByLabelText('Civil status'), 'widowed');
    await userEvent.clear(within(drawer).getByLabelText('Occupation'));
    await userEvent.type(within(drawer).getByLabelText('Occupation'), 'Pharmacist');
    await userEvent.clear(within(drawer).getByLabelText('Employer'));
    await userEvent.type(within(drawer).getByLabelText('Employer'), 'City Hospital');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Client updated', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.find((x) => x.id === c.id)).toMatchObject({ sex: 'female', civilStatus: 'widowed', occupation: 'Pharmacist', employer: 'City Hospital', clientSince: '2009-06-15' });
  });

  it('marks a client as an Orphaned Client (issue years back to 1980), and a blocked save says what to fix', async () => {
    const c = getState().clients.find((x) => x.status === 'active' && !x.archivedAt)!;
    renderAt(`/clients/${c.id}?edit=1`);
    const drawer = await screen.findByRole('dialog', { name: `Edit ${c.firstName} ${c.lastName}` }, SLOW);
    const status = within(drawer).getByLabelText(/^status/i);
    expect(within(status).getByRole('option', { name: 'Orphaned Client' })).toBeInTheDocument();
    await userEvent.selectOptions(status, 'orphaned');
    await userEvent.selectOptions(within(drawer).getByLabelText(/issue year/i), '1998');

    await userEvent.clear(within(drawer).getByLabelText(/first name/i));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }));
    expect(await within(drawer).findByText(/Not saved yet\. Please check: First name/)).toBeInTheDocument();

    await userEvent.type(within(drawer).getByLabelText(/first name/i), c.firstName);
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Client updated', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients.find((x) => x.id === c.id)).toMatchObject({ status: 'orphaned', clientSince: '1998-01-01' });
    expect(await screen.findAllByText('Orphaned Client', {}, SLOW)).not.toHaveLength(0);
  });

  it('shows a clear message for an unknown client', async () => {
    renderAt('/clients/does-not-exist');
    expect(await screen.findByText('Client not found', {}, SLOW)).toBeInTheDocument();
  });
});

describe('Issue year (existing clients from 2015)', () => {
  it('adds an existing client with issue year 2016', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: /add client/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Add client' });
    await userEvent.type(within(drawer).getByLabelText(/first name/i), 'Lorna');
    await userEvent.type(within(drawer).getByLabelText(/last name/i), 'Aguilar');
    await userEvent.type(within(drawer).getByLabelText(/mobile number/i), '0918 999 0001');
    await userEvent.selectOptions(within(drawer).getByLabelText(/^status/i), 'active');
    await userEvent.type(within(drawer).getByLabelText(/birth date/i), '1980-02-02');
    const since = within(drawer).getByLabelText(/issue year/i);
    expect(within(since).getAllByRole('option').map((o) => o.textContent)).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016', '2015']);
    await userEvent.selectOptions(since, '2016');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save client' }));
    expect(await screen.findByText('Client added', {}, SLOW)).toBeInTheDocument();
    expect(getState().clients[0]).toMatchObject({ firstName: 'Lorna', clientSince: '2016-01-01' });
  });

  it('prospects have no issue year field', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: /add client/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Add client' });
    expect(within(drawer).queryByLabelText(/issue year/i)).not.toBeInTheDocument();
  });

  it('filters the list by issue year (plain years in the dropdown)', async () => {
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    const issueYear = screen.getByLabelText('Issue year');
    // Plain years only, no "Client since" wording.
    expect(within(issueYear).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any issue year', '2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016', '2015']);
    await userEvent.selectOptions(issueYear, '2015');
    await vi.waitFor(() => {
      const rows = within(table()).getAllByRole('row').slice(1);
      expect(rows.length).toBeGreaterThan(0);
      rows.forEach((r) => expect(r).toHaveTextContent('issued 2015'));
    }, SLOW);
    // "Archived" is a choice inside the Status dropdown (no separate box), so the filters fit on one line.
    expect(within(screen.getByLabelText('Status')).getByRole('option', { name: 'Archived' })).toBeInTheDocument();
    expect(screen.queryByLabelText('View')).not.toBeInTheDocument();
  });

  it('choosing "Archived" in Status shows archived clients', async () => {
    const c = getState().clients.find((x) => x.status === 'prospect')!;
    c.archivedAt = '2026-11-01T00:00:00.000Z';
    renderAt('/clients');
    await screen.findByRole('table', { name: 'Clients' }, SLOW);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'archived');
    await within(table()).findByText(`${c.firstName} ${c.lastName}`, {}, SLOW);
    expect(within(table()).getAllByText('Archived').length).toBeGreaterThan(0);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'all');
    await vi.waitFor(() => expect(within(table()).queryByText('Archived')).not.toBeInTheDocument(), SLOW);
  });
});
