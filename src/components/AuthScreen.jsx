import React, { useState, useEffect } from 'react';
import {
  Mail,
  Smartphone,
  ArrowRight,
  KeyRound,
  Sparkles,
  Database,
  Lock,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

function formatPhoneE164(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('+')) {
    return '+' + trimmed.slice(1).replace(/\D/g, '');
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return trimmed;
}

/**
 * Funky & Minimal Auth Screen (Phase 2)
 * Supports:
 * 1. Email + Password (Sign In / Sign Up)
 * 2. Email OTP / Magic Link
 * 3. Phone SMS OTP (with E.164 +91 auto-formatting)
 * 4. Google OAuth
 * Plus live Supabase provider capability inspection so disabled providers show exact setup steps.
 */
export function AuthScreen({ onUseLocalMode }) {
  const [authTab, setAuthTab] = useState('email-pass'); // 'email-pass' | 'email-otp' | 'phone'
  const [passMode, setPassMode] = useState('signin'); // 'signin' | 'signup'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [providerStatus, setProviderStatus] = useState(null);

  // Inspect live Supabase auth provider availability + catch any OAuth redirect errors in URL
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

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
    fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.external) setProviderStatus(data.external);
      })
      .catch(() => {});
  }, []);

  const googleEnabled = providerStatus ? Boolean(providerStatus.google) : true;
  const phoneEnabled = providerStatus ? Boolean(providerStatus.phone) : true;

  const resetMessages = () => {
    setErrorMsg('');
    setInfoMsg('');
  };

  const handleEmailPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!supabase || !identifier.trim() || !password) return;
    setLoading(true);
    resetMessages();

    try {
      if (passMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: identifier.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          setInfoMsg(
            'Account created! Check your email inbox to confirm your address, then sign in.'
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: identifier.trim(),
          password,
        });
        if (error) throw error;
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (!supabase || !identifier.trim()) return;
    setLoading(true);
    resetMessages();

    try {
      if (authTab === 'phone') {
        if (!phoneEnabled) {
          throw new Error(
            'Phone Auth is currently disabled in your Supabase project. Enable Authentication → Providers → Phone (with Twilio or Test OTP numbers) in Supabase Dashboard.'
          );
        }
        const formattedPhone = formatPhoneE164(identifier);
        setIdentifier(formattedPhone);
        const { error } = await supabase.auth.signInWithOtp({ phone: formattedPhone });
        if (error) throw error;
        setOtpSent(true);
        setInfoMsg(`SMS OTP sent to ${formattedPhone}. Enter the 6-digit code below.`);
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: identifier.trim(),
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setOtpSent(true);
        setInfoMsg('Check your email inbox for a 6-digit OTP code or Magic Link.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Could not send verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!supabase || !otpCode.trim()) return;
    setLoading(true);
    resetMessages();

    try {
      const payload =
        authTab === 'email-otp'
          ? { email: identifier.trim(), token: otpCode.trim(), type: 'email' }
          : { phone: formatPhoneE164(identifier), token: otpCode.trim(), type: 'sms' };

      const { error } = await supabase.auth.verifyOtp(payload);
      if (error) throw error;
    } catch (err) {
      setErrorMsg(err.message || 'Invalid or expired OTP code.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!supabase) return;
    resetMessages();

    if (!googleEnabled) {
      setErrorMsg(
        `Google OAuth is disabled in your Supabase project. Enable it in Supabase Dashboard → Authentication → Providers → Google using callback URL: ${SUPABASE_URL}/auth/v1/callback`
      );
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (err) {
      setErrorMsg(err.message || 'Google sign-in failed.');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090A0F] bg-dot-matrix px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center">
          <div className="inline-flex flex-col items-center">
            <h1 className="font-syne text-3xl font-extrabold tracking-tight leading-none">
              <span className="text-[#FF3366]">Split</span>
              <span className="text-white">Feed</span>
            </h1>
            <div className="mt-1 h-[3px] w-full rounded-full bg-gradient-to-r from-[#FF3366] via-[#CCFF00] to-[#00F0FF]" />
          </div>
          <p className="mt-2 font-mono-num text-[11px] uppercase tracking-widest text-slate-400">
            CLOUD LEDGER • SHADOW PROFILES • PAISE-EXACT
          </p>
        </div>

        {/* Auth Card */}
        <div className="brutal-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-[#00F0FF]">
              SIGN IN OR SIGN UP
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-[#CCFF00]/15 px-2 py-0.5 font-mono-num text-[9.5px] font-bold text-[#CCFF00]">
              <Database className="h-3 w-3" /> SUPABASE CLOUD
            </span>
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className={`brutal-btn mt-4 flex w-full items-center justify-between rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors ${
              googleEnabled
                ? 'border-[#2B3042] bg-[#171A25] text-white hover:border-[#00F0FF]'
                : 'border-[#2B3042] bg-[#12141D] text-slate-300 hover:border-[#FACC15]/60'
            }`}
          >
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#CCFF00]" />
              <span>Continue with Google</span>
            </span>
            {!googleEnabled && (
              <span className="rounded bg-[#FACC15]/15 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-[#FACC15]">
                NEEDS SETUP
              </span>
            )}
          </button>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#232736]" />
            <span className="font-mono-num text-[10px] uppercase text-slate-500">
              OR EMAIL / PHONE
            </span>
            <div className="h-px flex-1 bg-[#232736]" />
          </div>

          {/* 3-Tab Switcher: Email+Pass | Email OTP | Phone OTP */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#090A0F] p-1">
            <button
              type="button"
              onClick={() => {
                setAuthTab('email-pass');
                setOtpSent(false);
                resetMessages();
              }}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 font-mono-num text-[10.5px] font-bold ${
                authTab === 'email-pass'
                  ? 'bg-[#202331] text-[#CCFF00]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="h-3 w-3" /> Password
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('email-otp');
                setOtpSent(false);
                resetMessages();
              }}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 font-mono-num text-[10.5px] font-bold ${
                authTab === 'email-otp'
                  ? 'bg-[#202331] text-[#00F0FF]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Mail className="h-3 w-3" /> Email OTP
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('phone');
                setOtpSent(false);
                resetMessages();
              }}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 font-mono-num text-[10.5px] font-bold ${
                authTab === 'phone'
                  ? 'bg-[#202331] text-[#FACC15]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Smartphone className="h-3 w-3" /> Phone
            </button>
          </div>

          {/* Tab 1: Email + Password */}
          {authTab === 'email-pass' && (
            <form onSubmit={handleEmailPasswordSubmit} className="mt-4 space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-[#1E2230] bg-[#0B0C12] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setPassMode('signin');
                    resetMessages();
                  }}
                  className={`flex-1 rounded py-1 font-mono-num text-[10px] font-bold uppercase ${
                    passMode === 'signin' ? 'bg-[#1D2130] text-white' : 'text-slate-500'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPassMode('signup');
                    resetMessages();
                  }}
                  className={`flex-1 rounded py-1 font-mono-num text-[10px] font-bold uppercase ${
                    passMode === 'signup' ? 'bg-[#1D2130] text-[#CCFF00]' : 'text-slate-500'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div>
                <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                  EMAIL ADDRESS
                </label>
                <input
                  type="email"
                  placeholder="kartavya@example.com"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#232736] bg-[#0B0C12] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-[#00F0FF] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                  PASSWORD
                </label>
                <input
                  type="password"
                  placeholder="Min 6 characters"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#232736] bg-[#0B0C12] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-[#00F0FF] focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-[#FF3366]/40 bg-[#FF3366]/10 px-3 py-2 text-xs text-[#FF3366]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {infoMsg && (
                <p className="rounded-lg border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-3 py-2 text-xs text-[#00F0FF]">
                  {infoMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-xl border border-[#CCFF00] bg-[#CCFF00] py-3 font-display text-sm font-bold uppercase tracking-wider text-[#090A0F] shadow-[3px_3px_0px_#232736] disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : passMode === 'signup'
                      ? 'Create SplitFeed Account'
                      : 'Sign In to SplitFeed'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {/* Tab 2 & 3: Email OTP / Phone OTP */}
          {authTab !== 'email-pass' && (
            <form onSubmit={otpSent ? handleVerifyOtp : handleSendOtp} className="mt-4 space-y-3">
              {authTab === 'phone' && !phoneEnabled && (
                <div className="rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-3 py-2 text-[11px] leading-snug text-[#FACC15]">
                  <strong>Supabase Phone Provider Disabled:</strong> Enable{' '}
                  <code>Authentication → Providers → Phone</code> in your Supabase Dashboard (and
                  add Twilio keys or Test Phone OTPs) to send SMS codes.
                </div>
              )}

              <div>
                <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                  {authTab === 'email-otp' ? 'EMAIL ADDRESS' : 'PHONE NUMBER (10-DIGIT OR +91)'}
                </label>
                <input
                  type={authTab === 'email-otp' ? 'email' : 'tel'}
                  placeholder={authTab === 'email-otp' ? 'kartavya@example.com' : '9811042108'}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  disabled={otpSent}
                  required
                  className="w-full rounded-xl border border-[#232736] bg-[#0B0C12] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-[#00F0FF] focus:outline-none disabled:opacity-60"
                />
              </div>

              {otpSent && (
                <div>
                  <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-[#CCFF00]">
                    ENTER 6-DIGIT OTP CODE
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#CCFF00]" />
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="123456"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      required
                      autoFocus
                      className="w-full rounded-xl border border-[#CCFF00]/50 bg-[#0B0C12] py-2.5 pl-9 pr-3 font-mono-num text-sm tracking-widest text-white focus:border-[#CCFF00] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-[#FF3366]/40 bg-[#FF3366]/10 px-3 py-2 text-xs text-[#FF3366]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {infoMsg && (
                <p className="rounded-lg border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-3 py-2 text-xs text-[#00F0FF]">
                  {infoMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-xl border border-[#CCFF00] bg-[#CCFF00] py-3 font-display text-sm font-bold uppercase tracking-wider text-[#090A0F] shadow-[3px_3px_0px_#232736] disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : otpSent
                      ? 'Verify & Enter SplitFeed'
                      : 'Send Verification Code'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>

              {otpSent && (
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode('');
                  }}
                  className="w-full text-center font-mono-num text-[11px] text-slate-400 hover:text-white"
                >
                  Use a different {authTab === 'email-otp' ? 'email' : 'phone number'}
                </button>
              )}
            </form>
          )}
        </div>

        {/* Local Mode Escape Hatch */}
        <div className="text-center">
          <button
            type="button"
            onClick={onUseLocalMode}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#232736] bg-[#12141D] px-4 py-2 font-mono-num text-[11px] font-bold text-slate-300 transition-colors hover:border-[#00F0FF] hover:text-[#00F0FF]"
          >
            Continue in Offline Local Demo Mode →
          </button>
        </div>
      </div>
    </div>
  );
}
