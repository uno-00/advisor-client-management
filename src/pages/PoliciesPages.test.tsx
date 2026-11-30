import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { UiProvider } from '@/context/UiContext';
import { dayOffset, setClock } from '@/lib/manila';
import { getState, resetStore } from '@/services/adapters/mock/store';
import ClientProfilePage from './ClientProfilePage';
import PoliciesPage from './PoliciesPage';
import PolicyDetailPage from './PolicyDetailPage';

const SLOW = { timeout: 6000 };

function renderAt(path: string) {
  return render(
    <Providers>
      <UiProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/policies" element={<PoliciesPage />} />
            <Route path="/policies/:id" element={<PolicyDetailPage />} />
            <Route path="/clients/:id" element={<ClientProfilePage />} />
          </Routes>
        </MemoryRouter>
      </UiProvider>
    </Providers>,
  );
}

const table = () => screen.getByRole('table', { name: 'Policies' });

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

describe('Policies list', () => {
  it('shows the first page with a correct total', async () => {
    const total = getState().policies.length;
    renderAt('/policies');
    await within(await screen.findByRole('table', { name: 'Policies' }, SLOW)).findAllByRole('row', {}, SLOW);
    expect(await screen.findByRole('navigation', { name: 'Pagination' }, SLOW)).toHaveTextContent(`Showing 1–25 of ${total}`);
  });

  it('searches by policy number and shows an empty state with a way back', async () => {
    const target = getState().policies[4];
    renderAt('/policies');
    await screen.findByRole('table', { name: 'Policies' }, SLOW);
    await userEvent.type(screen.getByLabelText(/search policy number/i), target.policyNumber);
    await within(table()).findByRole('link', { name: target.policyNumber }, SLOW);

    await userEvent.clear(screen.getByLabelText(/search policy number/i));
    await userEvent.type(screen.getByLabelText(/search policy number/i), 'zzzz-none');
    expect(await screen.findByText('No policies match your filters', {}, SLOW)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('table', { name: 'Policies' }, SLOW)).toBeInTheDocument();
  });

  it('filters by status', async () => {
    renderAt('/policies');
    await screen.findByRole('table', { name: 'Policies' }, SLOW);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'lapsed');
    await within(table()).findAllByText('Lapsed', {}, SLOW);
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((r) => expect(within(r).getByText('Lapsed')).toBeInTheDocument());
  });
});

describe('Register policy drawer', () => {
  it('shows field-level errors and saves nothing when invalid', async () => {
    renderAt('/policies');
    await screen.findByRole('table', { name: 'Policies' }, SLOW);
    const before = getState().policies.length;
    await userEvent.click(screen.getByRole('button', { name: /register policy/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save policy' }));
    expect(await screen.findByText('Choose the policy owner')).toBeInTheDocument();
    expect(screen.getByText('Enter the product name')).toBeInTheDocument();
    expect(screen.getByText('Enter the issue date')).toBeInTheDocument();
    expect(getState().policies.length).toBe(before);
  });

  it('blocks a duplicate policy number from the server and then registers a valid policy', async () => {
    const existing = getState().policies[0];
    const owner = getState().clients.find((c) => c.status === 'active')!;
    renderAt('/policies');
    await screen.findByRole('table', { name: 'Policies' }, SLOW);
    const before = getState().policies.length;

    await userEvent.click(screen.getByRole('button', { name: /register policy/i }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: `${owner.firstName} ${owner.lastName}` }, SLOW);
    await userEvent.selectOptions(within(dialog).getByLabelText(/owner \(client\)/i), owner.id);
    await userEvent.type(within(dialog).getByLabelText(/^policy number/i), existing.policyNumber);
    await userEvent.type(within(dialog).getByLabelText(/product name/i), 'Health Shield Plus');
    await userEvent.type(within(dialog).getByLabelText(/first issue date/i), dayOffset(-10));
    await userEvent.type(within(dialog).getByLabelText(/modal premium/i), '1500');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save policy' }));

    expect(await within(dialog).findByText(/already registered/, {}, SLOW)).toBeInTheDocument();
    expect(getState().policies.length).toBe(before);

    const number = within(dialog).getByLabelText(/^policy number/i);
    await userEvent.clear(number);
    await userEvent.type(number, 'NEW-7777');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save policy' }));
    expect(await screen.findByText('Policy registered', {}, SLOW)).toBeInTheDocument();
    expect(getState().policies.length).toBe(before + 1);
    expect(getState().policies[0]).toMatchObject({ policyNumber: 'NEW-7777', ownerId: owner.id, premiumCents: 150000 });
  });
});

describe('Policy detail', () => {
  const inForce = () => getState().policies.find((p) => p.status === 'in_force')!;

  it('shows the policy and switches tabs', async () => {
    const p = inForce();
    renderAt(`/policies/${p.id}`);
    expect(await screen.findByRole('heading', { name: p.policyNumber }, SLOW)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /premiums/i }));
    expect(await screen.findByRole('table', { name: `Premium installments for ${p.policyNumber}` })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /history/i }));
    expect(await screen.findByText('Policy registered')).toBeInTheDocument();
  });

  it('marking a policy lapsed needs a reason and the typed confirmation word', async () => {
    const p = inForce();
    renderAt(`/policies/${p.id}`);
    await screen.findByRole('heading', { name: p.policyNumber }, SLOW);
    await userEvent.click(screen.getByRole('button', { name: /change status/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/new status/i), 'lapsed');

    const confirm = within(dialog).getByRole('button', { name: /mark lapsed/i });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Unpaid for three months');
    expect(confirm).toBeDisabled(); // still needs the typed word
    await userEvent.type(within(dialog).getByLabelText(/type lapsed to confirm/i), 'LAPSED');
    expect(confirm).toBeEnabled();
    expect(getState().policies.find((x) => x.id === p.id)!.status).toBe('in_force'); // nothing changed yet

    await userEvent.click(confirm);
    expect(await screen.findByText('Marked lapsed', {}, SLOW)).toBeInTheDocument();
    expect(getState().policies.find((x) => x.id === p.id)!.status).toBe('lapsed');
  });

  it('a closed policy cannot be edited', async () => {
    const p = inForce();
    p.status = 'cancelled';
    renderAt(`/policies/${p.id}`);
    await screen.findByRole('heading', { name: p.policyNumber }, SLOW);
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /change status/i })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/closed/);
  });

  it('shows a clear message for an unknown policy', async () => {
    renderAt('/policies/does-not-exist');
    expect(await screen.findByText('Policy not found', {}, SLOW)).toBeInTheDocument();
  });
});

describe('Client profile → Add policy', () => {
  it('opens the form with the client already chosen and locked', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    renderAt(`/clients/${c.id}?tab=policies`);
    await screen.findByRole('heading', { name: `${c.firstName} ${c.lastName}` }, SLOW);
    await userEvent.click(await screen.findByRole('button', { name: /add policy/i }));
    const dialog = await screen.findByRole('dialog');
    const owner = within(dialog).getByLabelText(/owner \(client\)/i) as HTMLInputElement;
    expect(owner).toHaveAttribute('readonly');
    await within(dialog).findByDisplayValue(`${c.firstName} ${c.lastName}`, {}, SLOW);
  });

  it('prospects get no Add policy button', async () => {
    const prospect = getState().clients.find((x) => x.status === 'prospect')!;
    renderAt(`/clients/${prospect.id}?tab=policies`);
    await screen.findByRole('heading', { name: `${prospect.firstName} ${prospect.lastName}` }, SLOW);
    await screen.findByText('No policies yet');
    expect(screen.queryByRole('button', { name: /add policy/i })).not.toBeInTheDocument();
  });
});
