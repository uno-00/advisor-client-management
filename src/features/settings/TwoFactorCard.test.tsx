import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Providers } from '@/app/providers';
import { TwoFactorCard } from './TwoFactorCard';

describe('Settings → two-step sign-in (demo mode)', () => {
  it('turns on with password → QR code → first code → backup codes that must be saved, then turns off', async () => {
    const user = userEvent.setup();
    render(<Providers><TwoFactorCard /></Providers>);

    await user.click(await screen.findByRole('button', { name: 'Turn on' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Your password'), '123');
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(await within(dialog).findByText('Your password is incorrect.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Your password'));
    await user.type(within(dialog).getByLabelText('Your password'), 'CorrectHorse12');
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));

    // A real QR code and the key to type in by hand.
    expect(await within(dialog).findByRole('img', { name: /qr code/i })).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/));
    expect(within(dialog).getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Code from the app'), '12');
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await within(dialog).findByText('Type the 6-digit code shown in the app.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Code from the app'), '3456');
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));

    // Ten backup codes; "Done" only after ticking that they were saved.
    dialog = await screen.findByRole('dialog', { name: 'Save your backup codes' });
    expect(within(within(dialog).getByRole('list', { name: 'Backup codes' })).getAllByRole('listitem')).toHaveLength(10);
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeDisabled();
    await user.click(within(dialog).getByLabelText('I saved my backup codes somewhere safe'));
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('On')).toBeInTheDocument();
    expect(screen.getByText('10 backup codes left')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    dialog = await screen.findByRole('dialog', { name: 'Turn off two-step sign-in?' });
    await user.type(within(dialog).getByLabelText('Your password'), 'CorrectHorse12');
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeInTheDocument();
  });
});
