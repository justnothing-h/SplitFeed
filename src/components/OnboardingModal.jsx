import React, { useState, useEffect } from 'react';
import { Sparkles, Check, AlertCircle, X } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FUNKY_AVATARS, ACCENT_COLORS } from '../data/demoData.js';
import { checkHandleAvailable } from '../lib/cloudAdapter.js';

/**
 * First-Time User Profile Onboarding & Edit Profile Modal
 * Enforces unique @handle availability against public.profiles.
 */
export function OnboardingModal({
  initialEmail,
  initialPhone,
  initialName,
  initialHandle = '',
  initialAvatarId = 'prism',
  initialAccentColor = '#CCFF00',
  isEditing = false,
  onClose = null,
  onComplete,
}) {
  const [displayName, setDisplayName] = useState(initialName || '');
  const [handle, setHandle] = useState(
    initialHandle ||
      (initialName ? `@${initialName.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '')
  );
  const [phone, setPhone] = useState(initialPhone || '');
  const [avatarId, setAvatarId] = useState(initialAvatarId || 'prism');
  const [accentColor, setAccentColor] = useState(initialAccentColor || '#CCFF00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [handleState, setHandleState] = useState('idle'); // 'idle' | 'checking' | 'available' | 'taken'

  useEffect(() => {
    const cleaned = handle.replace(/^@+/, '').trim();
    if (!cleaned || cleaned.length < 2) {
      setHandleState('idle');
      return;
    }

    let cancelled = false;
    setHandleState('checking');
    const timer = setTimeout(async () => {
      const ok = await checkHandleAvailable(cleaned);
      if (!cancelled) {
        setHandleState(ok ? 'available' : 'taken');
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [handle]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!displayName.trim() || handleState === 'taken') return;
    setSaving(true);
    setError('');
    try {
      const normalizedHandle = handle.trim().startsWith('@')
        ? handle.trim().toLowerCase()
        : `@${(handle.trim() || displayName.trim()).toLowerCase().replace(/[^a-z0-9_]/g, '')}`;

      await onComplete({
        displayName: displayName.trim(),
        handle: normalizedHandle,
        phone: phone.trim() || null,
        email: initialEmail || null,
        avatarId,
        accentColor,
      });
    } catch (err) {
      setError(err.message || 'Failed to save profile.');
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0A0A0C] px-4 py-8">
      <div className="brutal-card w-full max-w-md rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              {isEditing ? 'ACCOUNT' : 'IDENTITY SETUP'}
            </span>
            <h2 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Edit Profile' : 'Claim Unique Handle'}
            </h2>
          </div>
          {isEditing && onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <Sparkles className="h-4 w-4 text-zinc-300" />
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex items-center gap-4 rounded-2xl border border-white/[0.06] bg-[#0F1013] p-3.5">
            <div
              className="rounded-full p-[2.5px]"
              style={{ border: `2px solid ${accentColor}` }}
            >
              <FunkyLogo avatarId={avatarId} accentColor={accentColor} size={50} />
            </div>
            <div>
              <p className="text-sm font-bold text-white">
                {displayName.trim() || 'Your Name'}
              </p>
              <p className="font-mono-num text-[11px] text-zinc-400">
                {handle.trim() || '@handle'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                NAME *
              </label>
              <input
                type="text"
                placeholder="Kartavya"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                  UNIQUE @HANDLE *
                </label>
                {handleState === 'available' && (
                  <span className="inline-flex items-center gap-0.5 font-mono-num text-[9.5px] font-semibold text-[#A3E635]">
                    <Check className="h-2.5 w-2.5" /> FREE
                  </span>
                )}
                {handleState === 'taken' && (
                  <span className="inline-flex items-center gap-0.5 font-mono-num text-[9.5px] font-semibold text-[#EF4444]">
                    <AlertCircle className="h-2.5 w-2.5" /> TAKEN
                  </span>
                )}
              </div>
              <input
                type="text"
                placeholder="@kartavya"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                required
                className={`w-full rounded-xl border bg-[#141518] px-3 py-2 font-mono-num text-xs text-white focus:outline-none ${
                  handleState === 'taken'
                    ? 'border-[#EF4444]'
                    : 'border-white/[0.08] focus:border-white/30'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
              PHONE (UNIQUE • LINKS SHADOW BILLS)
            </label>
            <input
              type="tel"
              placeholder="+91 98110 42108"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
              LOGO
            </label>
            <div className="grid grid-cols-4 gap-2">
              {FUNKY_AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setAvatarId(av.id)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors ${
                    avatarId === av.id
                      ? 'border-white bg-white/[0.06]'
                      : 'border-white/[0.06] bg-[#141518] hover:border-white/20'
                  }`}
                >
                  <FunkyLogo avatarId={av.id} accentColor={accentColor} size={30} />
                  <span className="font-mono-num text-[9px] text-zinc-400">{av.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
              RING ACCENT
            </label>
            <div className="flex items-center gap-2.5">
              {ACCENT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setAccentColor(color)}
                  className={`h-7 w-7 rounded-full border-2 transition-transform ${
                    accentColor === color ? 'scale-110 border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#EF4444]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || !displayName.trim() || handleState === 'taken'}
            className="brutal-btn w-full rounded-xl bg-white py-3 font-display text-sm font-bold text-[#0A0A0C] disabled:opacity-50"
          >
            {saving ? 'Saving...' : isEditing ? 'Save Profile' : 'Enter SplitFeed'}
          </button>
        </form>
      </div>
    </div>
  );
}
