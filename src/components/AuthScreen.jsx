import React, { useState, useEffect } from 'react';
import { ArrowRight, MailCheck, KeyRound, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabaseClient.js';
import {
  sanitizeAuthError,
  extractAuthUrlError,
  buildEmailAuthOtpPayload,
} from '../lib/authHelpers.js';

/**
 * Outlays Login Screen:
 * - Name + Email -> sends Supabase verification link (with emailRedirectTo) + supports 6-digit OTP
 * - Google OAuth option that automatically imports Google profile picture
 */
export function AuthScreen() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const urlErr = extractAuthUrlError(window.location.search, window.location.hash);
    if (urlErr) {
      setErrorMsg(urlErr);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    const cleanedName = fullName.trim();
    const cleanedEmail = email.trim();
    if (!supabase || !cleanedName || !cleanedEmail) return;
    setLoading(true);
    setErrorMsg('');

    try {
      const payload = buildEmailAuthOtpPayload({
        fullName: cleanedName,
        email: cleanedEmail,
        origin: window.location.origin,
      });
      const { error } = await supabase.auth.signInWithOtp(payload);
      if (error) throw error;
      setCodeSent(true);
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err.message || 'Could not send verification link.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const token = otpCode.trim();
    const cleanedEmail = email.trim();
    if (!supabase || !token) return;
    setLoading(true);
    setErrorMsg('');

    try {
      let { error } = await supabase.auth.verifyOtp({
        email: cleanedEmail,
        token,
        type: 'email',
      });
      if (error) {
        const signupRes = await supabase.auth.verifyOtp({
          email: cleanedEmail,
          token,
          type: 'signup',
        });
        error = signupRes.error;
      }
      if (error) throw error;
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err.message || 'Invalid or expired code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!supabase) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err.message || 'Google sign-in failed.'));
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-black px-5 py-10">
      <div className="w-full max-w-sm space-y-7">
        <div className="space-y-1.5 text-center">
          <h1 className="font-display text-4xl font-bold tracking-tight text-white">
            Outlays
          </h1>
          <p className="text-sm text-zinc-400">Mutual expense ledger</p>
        </div>

        <div className="ambient-card-neutral rounded-[26px] p-6">
          {!codeSent ? (
            <div className="space-y-5">
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label
                    htmlFor="outlays-login-name"
                    className="mb-1.5 block text-xs font-medium text-zinc-400"
                  >
                    Name
                  </label>
                  <input
                    id="outlays-login-name"
                    type="text"
                    autoComplete="name"
                    autoFocus
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    className="w-full rounded-2xl border border-white/15 bg-black px-4 py-3 text-base text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="outlays-login-email"
                    className="mb-1.5 block text-xs font-medium text-zinc-400"
                  >
                    Email
                  </label>
                  <input
                    id="outlays-login-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full rounded-2xl border border-white/15 bg-black px-4 py-3 text-base text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  />
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[#F87171]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !fullName.trim() || !email.trim()}
                  className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <span>{loading ? 'Sending link...' : 'Send Verification Link'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-xs text-zinc-500">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="brutal-btn flex w-full items-center justify-center gap-2.5 rounded-full border border-white/15 bg-black py-3 text-sm font-semibold text-white transition-colors hover:border-white/40 disabled:opacity-40"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#FFFFFF"
                    d="M21.35 11.1H12v3.8h5.35c-.25 1.45-1.15 2.7-2.5 3.5v2.9h4.05c2.35-2.15 3.7-5.35 3.7-9.15 0-.4-.05-.75-.1-1.05z"
                  />
                  <path
                    fill="#D4D4D8"
                    d="M12 22c3.3 0 6.1-1.1 8.1-2.95l-4.05-2.9c-1.1.75-2.5 1.2-4.05 1.2-3.1 0-5.75-2.1-6.7-4.95H1.15v3.05C3.2 19.55 7.3 22 12 22z"
                  />
                  <path
                    fill="#A1A1AA"
                    d="M5.3 12.4c-.25-.7-.4-1.45-.4-2.4s.15-1.7.4-2.4V4.55H1.15C.4 6.15 0 8 0 10s.4 3.85 1.15 5.45l4.15-3.05z"
                  />
                  <path
                    fill="#F4F4F5"
                    d="M12 4.65c1.8 0 3.4.6 4.65 1.85l3.5-3.5C18.05 1.15 15.25 0 12 0 7.3 0 3.2 2.45 1.15 6.05l4.15 3.05C6.25 6.75 8.9 4.65 12 4.65z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black">
                  <MailCheck className="h-4 w-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-white">Check your email</p>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    Sent a verification link to{' '}
                    <span className="font-medium text-zinc-200">{email.trim()}</span>. Open the
                    email and click the sign-in link to enter Outlays.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="outlays-login-otp"
                  className="block text-xs font-medium text-zinc-400"
                >
                  Or enter 6-digit code (if shown in email)
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="outlays-login-otp"
                    type="text"
                    inputMode="numeric"
                    placeholder="6-digit code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="w-full rounded-2xl border border-white/20 bg-black py-3 pl-11 pr-4 font-mono-num text-base tracking-widest text-white placeholder:tracking-normal placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[#F87171]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {otpCode.trim() && (
                <button
                  type="submit"
                  disabled={loading}
                  className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <span>{loading ? 'Verifying...' : 'Verify Code'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <div className="flex items-center justify-between pt-1 text-xs text-zinc-400">
                <button
                  type="button"
                  onClick={() => {
                    setCodeSent(false);
                    setOtpCode('');
                    setErrorMsg('');
                  }}
                  className="hover:text-white"
                >
                  Change details
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendOtp}
                  className="hover:text-white disabled:opacity-40"
                >
                  Resend link
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
