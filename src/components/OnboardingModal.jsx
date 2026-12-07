import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Check,
  AlertCircle,
  X,
  ImagePlus,
  RotateCcw,
  Lock,
  LogOut,
  BellRing,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { AVATAR_GLYPHS as FUNKY_AVATARS, ACCENT_COLORS } from '../data/constants.js';
import { checkHandleAvailable } from '../lib/cloudAdapter.js';
import { uploadProfileAvatar } from '../lib/avatarUpload.js';

/**
 * First-Time User Profile Onboarding & Edit Profile Modal
 * - Defaults to Google OAuth profile picture when available
 * - Supports custom profile picture upload from gallery
 * - Enforces unique @handle availability against public.profiles in Cloud Mode
 */
export function OnboardingModal({
  userId = null,
  initialEmail = '',
  initialPhone = '',
  initialUpiId = '',
  initialName = '',
  initialHandle = '',
  initialAvatarId = 'prism',
  initialAvatarUrl = null,
  googleAvatarUrl = null,
  initialAccentColor = '#CCFF00',
  isEditing = false,
  isCloudActive = true,
  pushSubscribed = false,
  pushSupportState = 'supported',
  onEnablePush = null,
  onSendTestPush = null,
  onClose = null,
  onSignOut = null,
  onComplete,
}) {
  const fileInputRef = useRef(null);
  const [displayName, setDisplayName] = useState(initialName || '');
  const [handle, setHandle] = useState(
    initialHandle ||
      (initialName ? `@${initialName.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '')
  );
  const [phone, setPhone] = useState(initialPhone || '');
  const [upiId, setUpiId] = useState(initialUpiId || '');
  const [avatarId, setAvatarId] = useState(initialAvatarId || 'prism');
  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl || googleAvatarUrl || null);
  const [accentColor, setAccentColor] = useState(initialAccentColor || '#CCFF00');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [handleState, setHandleState] = useState('idle'); // 'idle' | 'checking' | 'available' | 'taken'

  useEffect(() => {
    if (!isCloudActive || isEditing) {
      setHandleState('idle');
      return;
    }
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
  }, [handle, isCloudActive]);

  const handleGallerySelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const uploadedUrl = await uploadProfileAvatar(file, isCloudActive ? userId : null);
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setError(err.message || 'Could not process image.');
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!displayName.trim() || (!isEditing && handleState === 'taken')) return;
    setSaving(true);
    setError('');
    try {
      const normalizedHandle = isEditing
        ? initialHandle || handle.trim()
        : handle.trim().startsWith('@')
          ? handle.trim().toLowerCase()
          : `@${(handle.trim() || displayName.trim()).toLowerCase().replace(/[^a-z0-9_]/g, '')}`;

      await onComplete({
        displayName: displayName.trim(),
        handle: normalizedHandle,
        isProfileUpdate: isEditing,
        phone: phone.trim() || null,
        upiId: upiId.trim() || null,
        email: initialEmail || null,
        avatarId,
        avatarUrl,
        accentColor,
      });
    } catch (err) {
      setError(err.message || 'Failed to save profile.');
      setSaving(false);
    }
  };

  return (
    <div
      className={`flex min-h-[100dvh] items-center justify-center px-3 py-4 sm:px-4 sm:py-8 ${
        isEditing ? 'bg-black/75 backdrop-blur-sm' : 'bg-[#0A0A0C]'
      }`}
    >
      <div className="brutal-card w-full max-w-md sm:max-w-lg rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              {isEditing ? 'ACCOUNT DETAILS' : 'IDENTITY SETUP'}
            </span>
            <h2 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Profile' : 'Setup Your Profile'}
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
          {/* Avatar Preview + Gallery Picker */}
          <div className="flex items-center gap-4 rounded-2xl border border-white/[0.06] bg-[#0F1013] p-3.5">
            <div
              className="rounded-full p-[2.5px]"
              style={{ border: `2px solid ${accentColor}` }}
            >
              <FunkyLogo
                avatarId={avatarId}
                avatarUrl={avatarUrl}
                accentColor={accentColor}
                size={54}
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-white">
                {displayName.trim() || 'Your Name'}
              </p>
              <p className="truncate font-mono-num text-[11px] text-zinc-400">
                {handle.trim() || '@handle'}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleGallerySelect}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-mono-num text-[10px] font-bold text-[#0A0A0C] hover:opacity-90 disabled:opacity-50"
                >
                  <ImagePlus className="h-3 w-3" />
                  <span>{uploadingPhoto ? 'UPLOADING...' : 'FROM GALLERY'}</span>
                </button>

                {googleAvatarUrl && avatarUrl !== googleAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl(googleAvatarUrl)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 font-mono-num text-[10px] text-zinc-300 hover:text-white"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>GOOGLE</span>
                  </button>
                )}

                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl(null)}
                    className="rounded-full border border-white/10 px-2 py-1 font-mono-num text-[10px] text-zinc-400 hover:text-white"
                  >
                    USE SVG
                  </button>
                )}
              </div>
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
                  {isEditing ? 'USERNAME (@HANDLE)' : 'UNIQUE @HANDLE *'}
                </label>
                {isEditing ? (
                  <span className="inline-flex items-center gap-1 font-mono-num text-[9.5px] font-semibold text-zinc-500">
                    <Lock className="h-2.5 w-2.5" /> UNEDITABLE
                  </span>
                ) : (
                  <>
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
                  </>
                )}
              </div>
              <input
                type="text"
                placeholder="@kartavya"
                value={isEditing ? initialHandle || handle : handle}
                onChange={(e) => {
                  if (!isEditing) setHandle(e.target.value);
                }}
                readOnly={isEditing}
                disabled={isEditing}
                required
                className={`w-full rounded-xl border bg-[#141518] px-3 py-2 font-mono-num text-xs focus:outline-none ${
                  isEditing
                    ? 'cursor-not-allowed border-white/[0.06] text-zinc-400 opacity-85'
                    : handleState === 'taken'
                      ? 'border-[#EF4444] text-white'
                      : 'border-white/[0.08] text-white focus:border-white/30'
                }`}
              />
            </div>
          </div>

          {isEditing && initialEmail && (
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                EMAIL
              </label>
              <input
                type="email"
                value={initialEmail}
                readOnly
                disabled
                className="w-full cursor-not-allowed rounded-xl border border-white/[0.06] bg-[#141518] px-3 py-2 font-mono-num text-xs text-zinc-400 opacity-85 focus:outline-none"
              />
            </div>
          )}

          {isCloudActive && (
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
          )}

          <div>
            <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
              YOUR UPI ID (OPTIONAL • FOR 1-TAP RECEIVE LINKS & QR)
            </label>
            <input
              type="text"
              placeholder="name@okaxis / 9811042108@ybl"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
              FALLBACK SVG ICON
            </label>
            <div className="grid grid-cols-4 gap-2">
              {FUNKY_AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => {
                    setAvatarId(av.id);
                    setAvatarUrl(null);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition-colors ${
                    !avatarUrl && avatarId === av.id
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

          {isEditing && isCloudActive && onEnablePush && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                  <BellRing className="h-3 w-3" />
                  <span>DEVICE PUSH NOTIFICATIONS</span>
                </p>
                <p className="mt-0.5 text-xs text-zinc-300">
                  {pushSupportState === 'ios-install-required'
                    ? 'Add Outlays to iPhone Home Screen to enable'
                    : pushSupportState === 'denied'
                      ? 'Blocked in browser settings'
                      : pushSubscribed
                        ? 'Active on this device'
                        : 'Get expense & settle alerts on your phone'}
                </p>
              </div>
              {pushSupportState === 'denied' || pushSupportState === 'ios-install-required' ? null : pushSubscribed && onSendTestPush ? (
                <button
                  type="button"
                  onClick={onSendTestPush}
                  className="shrink-0 rounded-full border border-[#4ADE80]/35 bg-[#4ADE80]/10 px-3 py-1 font-mono-num text-[10.5px] font-semibold text-[#4ADE80] hover:bg-[#4ADE80]/20"
                >
                  TEST
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onEnablePush}
                  className="shrink-0 rounded-full bg-white px-3 py-1 font-mono-num text-[10.5px] font-bold text-black hover:opacity-90"
                >
                  ENABLE
                </button>
              )}
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#EF4444]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={
              saving ||
              uploadingPhoto ||
              !displayName.trim() ||
              (!isEditing && handleState === 'taken')
            }
            className="brutal-btn w-full rounded-xl bg-white py-3 font-display text-sm font-bold text-black disabled:opacity-50"
          >
            {saving ? 'Saving...' : isEditing ? 'Save Profile' : 'Enter Outlays'}
          </button>

          {isEditing && onSignOut && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onSignOut();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 py-2.5 font-display text-sm font-semibold text-[#F87171] transition-colors hover:bg-red-500/20"
            >
              <LogOut className="h-4 w-4" />
              <span>Log out</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
