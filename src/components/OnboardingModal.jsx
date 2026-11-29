import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FUNKY_AVATARS, ACCENT_COLORS } from '../data/demoData.js';

/**
 * First-Time User Profile Onboarding (Phase 2)
 * Lets user set display name, @handle, optional phone (for Shadow Profile claiming),
 * and pick their Funky Minimal SVG Logo + Accent Color.
 */
export function OnboardingModal({ initialEmail, initialPhone, initialName, onComplete }) {
  const [displayName, setDisplayName] = useState(initialName || '');
  const [handle, setHandle] = useState(
    initialName ? `@${initialName.toLowerCase().replace(/[^a-z0-9]/g, '')}` : ''
  );
  const [phone, setPhone] = useState(initialPhone || '');
  const [avatarId, setAvatarId] = useState('prism');
  const [accentColor, setAccentColor] = useState('#CCFF00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    setError('');
    try {
      await onComplete({
        displayName: displayName.trim(),
        handle: handle.trim() || `@${displayName.trim().toLowerCase().replace(/\s+/g, '')}`,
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
    <div className="flex min-h-screen items-center justify-center bg-[#090A0F] bg-dot-matrix px-4 py-8">
      <div className="brutal-card w-full max-w-md rounded-2xl p-5">
        <div className="flex items-center justify-between border-b border-[#232736] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-bold uppercase tracking-widest text-[#CCFF00]">
              STEP 1 • IDENTITY SETUP
            </span>
            <h2 className="font-display text-xl font-bold text-white">
              Claim Your Funky Logo
            </h2>
          </div>
          <Sparkles className="h-5 w-5 text-[#CCFF00]" />
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Live Node 0 Preview */}
          <div className="flex items-center gap-4 rounded-xl border border-[#232736] bg-[#0B0C12] p-3.5">
            <div
              className="rounded-full p-[3px]"
              style={{ border: `2.5px solid ${accentColor}` }}
            >
              <FunkyLogo avatarId={avatarId} accentColor={accentColor} size={52} />
            </div>
            <div>
              <p className="text-sm font-bold text-white">
                {displayName.trim() || 'Your Name'}
              </p>
              <p className="font-mono-num text-[11px] text-[#00F0FF]">
                {handle.trim() || '@handle'}
              </p>
              <p className="mt-0.5 font-mono-num text-[10px] text-slate-400">
                Matching shadow bills auto-link on save
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                DISPLAY NAME *
              </label>
              <input
                type="text"
                placeholder="Kartavya"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 text-sm text-white focus:border-[#00F0FF] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                @HANDLE
              </label>
              <input
                type="text"
                placeholder="@kartavya"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 font-mono-num text-xs text-white focus:border-[#00F0FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
              PHONE NUMBER (OPTIONAL — LINKS SHADOW LEDGERS)
            </label>
            <input
              type="tel"
              placeholder="+91 98110 42108"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 font-mono-num text-xs text-white placeholder:text-slate-500 focus:border-[#00F0FF] focus:outline-none"
            />
          </div>

          {/* Logo Picker */}
          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
              PICK YOUR SVG LOGO
            </label>
            <div className="grid grid-cols-4 gap-2">
              {FUNKY_AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setAvatarId(av.id)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition-all ${
                    avatarId === av.id
                      ? 'border-[#CCFF00] bg-[#CCFF00]/10'
                      : 'border-[#232736] bg-[#12141D] hover:border-slate-600'
                  }`}
                >
                  <FunkyLogo avatarId={av.id} accentColor={accentColor} size={32} />
                  <span className="font-mono-num text-[9px] text-slate-300">{av.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
              ACCENT COLOR
            </label>
            <div className="flex items-center gap-2.5">
              {ACCENT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setAccentColor(color)}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    accentColor === color ? 'scale-110 border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-[#FF3366]/40 bg-[#FF3366]/10 px-3 py-2 text-xs text-[#FF3366]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || !displayName.trim()}
            className="brutal-btn w-full rounded-xl border border-[#CCFF00] bg-[#CCFF00] py-3 font-display text-sm font-bold uppercase tracking-wider text-[#090A0F] shadow-[3px_3px_0px_#232736] disabled:opacity-50"
          >
            {saving ? 'Claiming Shadow Ledgers...' : 'Enter Cloud SplitFeed'}
          </button>
        </form>
      </div>
    </div>
  );
}
