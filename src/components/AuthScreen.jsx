import React, { useState, useEffect } from 'react';
import { ArrowRight, KeyRound, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabaseClient.js';

function sanitizeAuthError(msg) {
  const text = String(msg || 'Authentication failed.');
  return text.replace(/https?:\/\/[^\s]*supabase\.co[^\s]*/gi, 'authentication server');
}

/**
 * Outlays Login Screen:
 * - Name + Email -> strict OTP verification (no Supabase URL displayed)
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
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const urlErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (urlErr) {
      setErrorMsg(sanitizeAuthError(decodeURIComponent(urlErr.replace(/\+/g, ' '))));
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
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanedEmail,
        options: {
          shouldCreateUser: true,
          data: {
            full_name: cleanedName,
            name: cleanedName,
          },
        },
      });
      if (error) throw error;
      setCodeSent(true);
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err.message || 'Could not send OTP code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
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
      setErrorMsg(sanitizeAuthError(err.message || 'Invalid or expired OTP code.'));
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
                  <span>{loading ? 'Sending OTP...' : 'Send OTP'}</span>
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
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">Enter OTP</p>
                <p className="truncate text-xs text-zinc-400">
                  Sent 6-digit OTP to {email.trim()}
                </p>
              </div>

              <div>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="outlays-login-otp"
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    placeholder="6-digit OTP"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                    className="w-full rounded-2xl border border-white/20 bg-black py-3.5 pl-11 pr-4 font-mono-num text-base tracking-widest text-white placeholder:tracking-normal placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[#F87171]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !otpCode.trim()}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <span>{loading ? 'Verifying...' : 'Verify & Enter'}</span>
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
                  Change details
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendOtp}
                  className="hover:text-white disabled:opacity-40"
                >
                  Resend OTP
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
