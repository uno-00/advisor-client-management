import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { mockUser } from '@/data/mock/seed';
import { api } from '@/services';
import { ApiError } from '@/services/http/errors';
import LoginPage from './LoginPage';

const renderLogin = () =>
  render(
    <Providers>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<p>dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </Providers>,
  );

async function passwordStep() {
  const user = userEvent.setup();
  renderLogin();
  await user.clear(await screen.findByLabelText(/^email/i));
  await user.type(screen.getByLabelText(/^email/i), 'danina@example.test');
  await user.type(screen.getByLabelText(/^password/i), 'CorrectHorse12');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return user;
}

afterEach(() => vi.restoreAllMocks());

describe('Sign-in with two-step sign-in on', () => {
  it('asks for the app code after the password, trusts the device by default, then opens the app', async () => {
    vi.spyOn(api.auth, 'me').mockResolvedValue(null);
    vi.spyOn(api.auth, 'login').mockResolvedValue({ twoFactor: true });
    const challenge = vi.spyOn(api.auth, 'twoFactorChallenge')
      .mockRejectedValueOnce(new ApiError({ status: 422, code: 'validation_failed', message: 'Invalid', errors: { code: ['That code is not right. Type the newest 6-digit code from your authenticator app.'] } }))
      .mockResolvedValueOnce({ ...mockUser, twoFactorEnabled: true });
    const user = await passwordStep();

    expect(await screen.findByRole('heading', { name: 'Two-step sign-in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Trust this device for 30 days')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Type the 6-digit code from your authenticator app.')).toBeInTheDocument();
    expect(challenge).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Code'), '111 111');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText(/That code is not right/)).toBeInTheDocument();
    expect(challenge).toHaveBeenLastCalledWith({ code: '111111', trustDevice: true });

    await user.clear(screen.getByLabelText('Code'));
    await user.type(screen.getByLabelText('Code'), '287082');
    await user.click(screen.getByLabelText('Trust this device for 30 days'));
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('dashboard')).toBeInTheDocument();
    expect(challenge).toHaveBeenLastCalledWith({ code: '287082', trustDevice: false });
  });

  it('accepts a backup code instead, and goes back to the password when the code step timed out', async () => {
    vi.spyOn(api.auth, 'me').mockResolvedValue(null);
    vi.spyOn(api.auth, 'login').mockResolvedValue({ twoFactor: true });
    const challenge = vi.spyOn(api.auth, 'twoFactorChallenge').mockRejectedValue(new ApiError({ status: 409, code: 'two_factor_expired', message: 'Your sign-in timed out. Enter your email and password again.' }));
    const user = await passwordStep();

    await user.click(await screen.findByRole('button', { name: 'Use a backup code' }));
    await user.type(screen.getByLabelText('Backup code'), 'k4p9x-2m7qd');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(challenge).toHaveBeenCalledWith({ recoveryCode: 'k4p9x-2m7qd', trustDevice: true });
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Your sign-in timed out');
  });

  it('signs straight in when two-step sign-in is off (or the device is trusted)', async () => {
    vi.spyOn(api.auth, 'me').mockResolvedValue(null);
    vi.spyOn(api.auth, 'login').mockResolvedValue(mockUser);
    await passwordStep();
    expect(await screen.findByText('dashboard')).toBeInTheDocument();
  });
});
