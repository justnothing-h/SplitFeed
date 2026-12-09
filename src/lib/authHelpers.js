/**
 * Pure authentication & view-gate helpers shared by AuthScreen and App.
 */

export function sanitizeAuthError(msg) {
  const text = String(msg || 'Authentication failed.').replace(
    /https?:\/\/[^\s]*supabase\.co[^\s]*/gi,
    'authentication server'
  );
  const lower = text.toLowerCase();
  if (
    lower.includes('email link is invalid or has expired') ||
    lower.includes('one-time token not found') ||
    lower.includes('otp_expired') ||
    lower.includes('token has expired')
  ) {
    return 'Your verification link has expired or was already used. Enter your email below to request a new link.';
  }
  return text;
}

export function extractAuthUrlError(search = '', hash = '') {
  const searchParams = new URLSearchParams(search || '');
  const hashParams = new URLSearchParams((hash || '').replace(/^#/, ''));
  const raw =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');
  if (!raw) return '';
  try {
    return sanitizeAuthError(decodeURIComponent(raw.replace(/\+/g, ' ')));
  } catch {
    return sanitizeAuthError(raw);
  }
}

export function hasAuthCallbackParams(search = '', hash = '') {
  const searchParams = new URLSearchParams(search || '');
  const hashParams = new URLSearchParams((hash || '').replace(/^#/, ''));
  return (
    searchParams.has('code') ||
    searchParams.has('error') ||
    searchParams.has('error_description') ||
    hashParams.has('access_token') ||
    hashParams.has('refresh_token') ||
    hashParams.has('error') ||
    hashParams.has('error_description')
  );
}

export function buildEmailAuthOtpPayload({ fullName = '', email = '', origin = '' }) {
  const cleanedName = String(fullName || '').trim();
  const cleanedEmail = String(email || '').trim();
  const options = {
    shouldCreateUser: true,
    data: {
      full_name: cleanedName,
      name: cleanedName,
    },
  };
  if (origin) {
    options.emailRedirectTo = origin;
  }
  return {
    email: cleanedEmail,
    options,
  };
}

/**
 * Determine which top-level screen App must render so transient profile sync states
 * never prematurely render the Main Portal with missing profile state or flicker Onboarding.
 */
export function resolveCloudViewGate({
  dataMode,
  isSupabaseConfigured,
  authLoading,
  session,
  sqlSetupOpen,
  profileSyncedUserId,
  profileLoadError,
  cloudProfile,
}) {
  if (dataMode !== 'cloud' || !isSupabaseConfigured) {
    return 'main';
  }
  if (authLoading) {
    return 'connecting';
  }
  if (!session?.user?.id) {
    return 'auth';
  }
  if (sqlSetupOpen) {
    return 'sql_setup';
  }
  if (profileSyncedUserId !== session.user.id) {
    return profileLoadError ? 'sync_error' : 'syncing';
  }
  if (!cloudProfile || !cloudProfile.onboarded) {
    return 'onboarding';
  }
  return 'main';
}
