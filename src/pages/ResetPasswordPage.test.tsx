import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { api } from '@/services';
import ResetPasswordPage from './ResetPasswordPage';

const renderAt = (url: string) =>
  render(
    <Providers>
      <MemoryRouter initialEntries={[url]}>
        <ResetPasswordPage />
      </MemoryRouter>
    </Providers>,
  );

describe('Reset password page (link from the email)', () => {
  it('explains when the link is incomplete', async () => {
    renderAt('/reset-password?email=advisor%40example.com');
    expect(await screen.findByRole('heading', { name: /this link is incomplete/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request a new one/i })).toHaveAttribute('href', '/forgot-password');
  });

  it('checks the new password, then sends token + email + password', async () => {
    const spy = vi.spyOn(api.auth, 'resetPassword');
    renderAt('/reset-password?token=abc123&email=advisor%40example.com');
    const user = userEvent.setup();
    expect(await screen.findByText('advisor@example.com')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^new password/i), 'short');
    await user.type(screen.getByLabelText(/confirm new password/i), 'other');
    await user.click(screen.getByRole('button', { name: /set new password/i }));
    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(screen.getByText(/do not match/i)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^new password/i));
    await user.type(screen.getByLabelText(/^new password/i), 'newpassword2026');
    await user.clear(screen.getByLabelText(/confirm new password/i));
    await user.type(screen.getByLabelText(/confirm new password/i), 'newpassword2026');
    await user.click(screen.getByRole('button', { name: /set new password/i }));
    expect(await screen.findByRole('heading', { name: /password changed/i }, { timeout: 5000 })).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith({ token: 'abc123', email: 'advisor@example.com', password: 'newpassword2026', passwordConfirmation: 'newpassword2026' });
  });
});
