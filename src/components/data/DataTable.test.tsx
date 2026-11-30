import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from './DataTable';
import { Pagination } from './Pagination';

interface Row {
  id: string;
  name: string;
}
const rows: Row[] = [
  { id: '1', name: 'Maria Santos' },
  { id: '2', name: 'Jose Reyes' },
];
const columns: Column<Row>[] = [{ key: 'name', header: 'Name', sortable: true, cell: (r) => r.name }];

describe('DataTable', () => {
  it('renders rows with an accessible caption', () => {
    render(<DataTable columns={columns} data={rows} rowKey={(r) => r.id} caption="Clients" />);
    expect(screen.getByRole('table', { name: 'Clients' })).toBeInTheDocument();
    expect(screen.getByText('Maria Santos')).toBeInTheDocument();
  });

  it('shows the empty state instead of an empty table', () => {
    render(<DataTable columns={columns} data={[]} rowKey={(r: Row) => r.id} caption="Clients" empty={<p>No clients yet</p>} />);
    expect(screen.getByText('No clients yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('toggles sort direction and reports it via aria-sort', async () => {
    const onSortChange = vi.fn();
    render(<DataTable columns={columns} data={rows} rowKey={(r) => r.id} caption="Clients" sort={{ key: 'name', dir: 'asc' }} onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: /name/i })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(screen.getByRole('button', { name: /name/i }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', dir: 'desc' });
  });

  it('supports row selection and select-all', async () => {
    const onToggleRow = vi.fn();
    const onToggleAll = vi.fn();
    render(<DataTable columns={columns} data={rows} rowKey={(r) => r.id} caption="Clients" selectedIds={new Set(['1'])} onToggleRow={onToggleRow} onToggleAll={onToggleAll} />);
    const body = screen.getAllByRole('row').slice(1);
    await userEvent.click(within(body[1]).getByRole('checkbox'));
    expect(onToggleRow).toHaveBeenCalledWith('2');
    await userEvent.click(screen.getByLabelText('Select all rows on this page'));
    expect(onToggleAll).toHaveBeenCalledWith(['1', '2'], true);
  });
});

describe('Pagination', () => {
  it('shows the range and disables edges', () => {
    render(<Pagination page={1} perPage={25} total={132} onPageChange={() => {}} />);
    expect(screen.getByText(/of 6/)).toBeInTheDocument();
    expect(screen.getByLabelText('Previous page')).toBeDisabled();
    expect(screen.getByLabelText('Next page')).toBeEnabled();
  });

  it('handles the empty list', () => {
    render(<Pagination page={1} perPage={25} total={0} onPageChange={() => {}} />);
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('pages forward', async () => {
    const onPageChange = vi.fn();
    render(<Pagination page={2} perPage={25} total={132} onPageChange={onPageChange} />);
    await userEvent.click(screen.getByLabelText('Next page'));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
});
