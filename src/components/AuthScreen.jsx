import React, { useState, useEffect } from 'react';
import { ArrowRight, KeyRound, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabaseClient.js';

/**
 * Minimal Email-First Seamless Auth Screen for Outlays:
 * 1. User enters their email address and taps Continue.
 * 2. Supabase sends a 6-digit login code + Magic Link (handles new or returning users seamlessly).
 * 3. Entering the code (or clicking the email link) signs right in.
 */
export function AuthScreen() {
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const urlErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (urlErr) {
      setErrorMsg(decodeURIComponent(urlErr.replace(/\+/g, ' ')));
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleSendCode = async (e) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!supabase || !cleaned) return;
    setLoading(true);
    setErrorMsg('');

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleaned,
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: true,
        },
      });
      if (error) throw error;
      setCodeSent(true);
    } catch (err) {
      setErrorMsg(err.message || 'Could not send sign-in code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    const token = otpCode.trim();
    if (!supabase || !token) return;
    setLoading(true);
    setErrorMsg('');

    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token,
        type: 'email',
      });
      if (error) throw error;
    } catch (err) {
      setErrorMsg(err.message || 'Invalid or expired code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-black px-5 py-10">
      <div className="w-full max-w-sm space-y-8">
        <div className="space-y-2 text-center">
          <h1 className="font-display text-4xl font-bold tracking-tight text-white">
            Outlays
          </h1>
          <p className="text-sm text-zinc-400">
            Mutual expense ledger
          </p>
        </div>

        <div className="ambient-card-neutral rounded-[26px] p-6">
          {!codeSent ? (
            <form onSubmit={handleSendCode} className="space-y-5">
              <div>
                <label
                  htmlFor="outlays-login-email"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Email address
                </label>
                <input
                  id="outlays-login-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full rounded-2xl border border-white/15 bg-black px-4 py-3.5 text-base text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-xs text-zinc-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !email.trim()}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-base font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <span>{loading ? 'Sending...' : 'Continue'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <div className="space-y-1">
                <p className="text-sm font-medium text-white">Check your inbox</p>
                <p className="truncate text-xs text-zinc-400">
                  Sent sign-in link &amp; code to {email.trim()}
                </p>
              </div>

              <div>
                <label
                  htmlFor="outlays-login-otp"
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-400"
                >
                  Verification code
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="outlays-login-otp"
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    placeholder="6-digit code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                    className="w-full rounded-2xl border border-white/20 bg-black py-3.5 pl-11 pr-4 font-mono-num text-base tracking-widest text-white placeholder:tracking-normal placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-xs text-zinc-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !otpCode.trim()}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-base font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <span>{loading ? 'Verifying...' : 'Sign In'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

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
                  Use another email
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendCode}
                  className="hover:text-white disabled:opacity-40"
                >
                  Resend code
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
