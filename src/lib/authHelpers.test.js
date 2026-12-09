import { describe, it, expect } from 'vitest';
import {
  sanitizeAuthError,
  extractAuthUrlError,
  hasAuthCallbackParams,
  buildEmailAuthOtpPayload,
  resolveCloudViewGate,
} from './authHelpers.js';

describe('Outlays Auth Helpers & View Gates', () => {
  it('builds signInWithOtp payload with emailRedirectTo for first-time verification links', () => {
    const payload = buildEmailAuthOtpPayload({
      fullName: '  Harshit Choudhary ',
      email: ' test@example.com ',
      origin: 'https://outlays.in',
    });

    expect(payload).toEqual({
      email: 'test@example.com',
      options: {
        shouldCreateUser: true,
        emailRedirectTo: 'https://outlays.in',
        data: {
          full_name: 'Harshit Choudhary',
          name: 'Harshit Choudhary',
        },
      },
    });
  });

  it('sanitizes expired Supabase email verification errors cleanly', () => {
    const err = sanitizeAuthError('403: Email link is invalid or has expired');
    expect(err.toLowerCase()).toContain('expired');
    expect(err).not.toContain('supabase.co');

    const extracted = extractAuthUrlError(
      '',
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(extracted).toContain('request a new link');
  });

  it('detects Supabase callback params in search or hash', () => {
    expect(hasAuthCallbackParams('?code=abc', '')).toBe(true);
    expect(hasAuthCallbackParams('', '#access_token=jwt&refresh_token=r')).toBe(true);
    expect(hasAuthCallbackParams('?action=add', '')).toBe(false);
  });

  it('holds syncing gate until profile sync completes for signed-in user', () => {
    const session = { user: { id: 'u1' } };

    // Before sync completes for u1 -> must stay in syncing, NEVER render main shell or flicker onboarding
    expect(
      resolveCloudViewGate({
        dataMode: 'cloud',
        isSupabaseConfigured: true,
        authLoading: false,
        session,
        sqlSetupOpen: false,
        profileSyncedUserId: null,
        profileLoadError: '',
        cloudProfile: null,
      })
    ).toBe('syncing');

    // Sync failed before resolving profile -> clean sync_error screen
    expect(
      resolveCloudViewGate({
        dataMode: 'cloud',
        isSupabaseConfigured: true,
        authLoading: false,
        session,
        sqlSetupOpen: false,
        profileSyncedUserId: null,
        profileLoadError: 'Network timeout',
        cloudProfile: null,
      })
    ).toBe('sync_error');

    // Sync succeeded for first-time user with onboarded: false -> onboarding
    expect(
      resolveCloudViewGate({
        dataMode: 'cloud',
        isSupabaseConfigured: true,
        authLoading: false,
        session,
        sqlSetupOpen: false,
        profileSyncedUserId: 'u1',
        profileLoadError: '',
        cloudProfile: { id: 'u1', onboarded: false },
      })
    ).toBe('onboarding');

    // Sync succeeded for onboarded user -> main portal
    expect(
      resolveCloudViewGate({
        dataMode: 'cloud',
        isSupabaseConfigured: true,
        authLoading: false,
        session,
        sqlSetupOpen: false,
        profileSyncedUserId: 'u1',
        profileLoadError: '',
        cloudProfile: { id: 'u1', onboarded: true },
      })
    ).toBe('main');
  });
});
