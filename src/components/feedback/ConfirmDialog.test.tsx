import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog, TypedConfirmDialog } from './ConfirmDialog';

describe('ConfirmDialog', () => {
  it('lists consequences and confirms', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onClose={() => {}} onConfirm={onConfirm} title="Archive client?" consequences={['Policies stay intact']} confirmLabel="Archive" />);
    expect(screen.getByText('Policies stay intact')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('renders nothing when closed', () => {
    render(<ConfirmDialog open={false} onClose={() => {}} onConfirm={() => {}} title="Hidden" />);
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
  });
});

// BR-SAFE-01: the only way to mark a policy Lapsed is an explicit, typed, reasoned confirmation.
describe('TypedConfirmDialog (mark policy lapsed)', () => {
  const setup = () => {
    const onConfirmWithReason = vi.fn();
    render(
      <TypedConfirmDialog
        open
        onClose={() => {}}
        onConfirm={() => {}}
        onConfirmWithReason={onConfirmWithReason}
        title="Mark policy as lapsed"
        phrase="LAPSED"
        reasonLabel="Reason"
        confirmLabel="Mark lapsed"
      >
        This is an official status change.
      </TypedConfirmDialog>,
    );
    return { onConfirmWithReason, button: screen.getByRole('button', { name: 'Mark lapsed' }) };
  };

  it('is disabled until the phrase AND a reason are provided', async () => {
    const { button, onConfirmWithReason } = setup();
    expect(button).toBeDisabled();

    await userEvent.type(screen.getByLabelText(/type/i), 'LAPSED');
    expect(button).toBeDisabled(); // phrase alone is not enough

    await userEvent.type(screen.getByLabelText(/reason/i), 'Client confirmed cancellation');
    expect(button).toBeEnabled();

    await userEvent.click(button);
    expect(onConfirmWithReason).toHaveBeenCalledWith('Client confirmed cancellation');
  });

  it('rejects a wrong-case phrase and too-short reasons', async () => {
    const { button } = setup();
    await userEvent.type(screen.getByLabelText(/type/i), 'lapsed');
    await userEvent.type(screen.getByLabelText(/reason/i), 'abc');
    expect(button).toBeDisabled();
  });
});
