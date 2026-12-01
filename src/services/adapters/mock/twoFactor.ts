// Demo mode: two-step sign-in settings work in memory (a real secret and QR code, so the app can be tried), but any
// 6-digit code is accepted and the demo sign-in never asks for one. The live app checks real codes on the server.
import { mockUser } from '@/data/mock/seed';
import { ApiError } from '@/services/http/errors';
import type { AuthApi } from '@/services/contracts';
import { simulate } from './db';

const state = { enabled: false, secret: '', codes: [] as string[] };

const invalid = (field: string, message: string) => new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors: { [field]: [message] } });

const checkPassword = (password: string) => {
  if (password.length < 6) throw invalid('password', 'Your password is incorrect.');
};

function base32(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  bytes.forEach((b) => (bits += b.toString(2).padStart(8, '0')));
  let out = '';
  for (let i = 0; i < bits.length; i += 5) out += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}

function newCodes(): string[] {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => {
    const c = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => alphabet[n % alphabet.length]).join('');
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}

export const mockTwoFactor: Pick<AuthApi, 'twoFactorChallenge' | 'twoFactorStatus' | 'twoFactorSetup' | 'twoFactorConfirm' | 'twoFactorRecoveryCodes' | 'twoFactorDisable'> = {
  twoFactorChallenge: () => simulate(() => ({ ...mockUser, twoFactorEnabled: state.enabled }), 300),
  twoFactorStatus: () => simulate(() => ({ enabled: state.enabled, recoveryCodesLeft: state.enabled ? state.codes.length : 0 }), 150),
  twoFactorSetup: (password) =>
    simulate(() => {
      checkPassword(password);
      if (state.enabled) throw invalid('password', 'Two-step sign-in is already on. Turn it off first to set up a new phone.');
      state.secret = base32(crypto.getRandomValues(new Uint8Array(20)));
      return { secret: state.secret, otpauthUrl: `otpauth://totp/AdvisorDesk%3A${encodeURIComponent(mockUser.email)}?secret=${state.secret}&issuer=AdvisorDesk&algorithm=SHA1&digits=6&period=30` };
    }, 300),
  twoFactorConfirm: (code) =>
    simulate(() => {
      if (!state.secret) throw invalid('code', 'Start the setup again.');
      if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) throw invalid('code', 'Type the 6-digit code from your authenticator app.');
      state.enabled = true;
      state.codes = newCodes();
      return { recoveryCodes: [...state.codes] };
    }, 300),
  twoFactorRecoveryCodes: (password) =>
    simulate(() => {
      checkPassword(password);
      state.codes = newCodes();
      return { recoveryCodes: [...state.codes] };
    }, 300),
  twoFactorDisable: (password) =>
    simulate(() => {
      checkPassword(password);
      Object.assign(state, { enabled: false, secret: '', codes: [] });
    }, 300),
};
