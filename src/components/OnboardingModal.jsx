import React, { useState, useEffect, useRef } from 'react';
import {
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
import { AvatarCropModal } from './AvatarCropModal.jsx';
import { checkHandleAvailable } from '../lib/cloudAdapter.js';
import { uploadCroppedAvatarBlob } from '../lib/avatarUpload.js';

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
  const [cropImageSrc, setCropImageSrc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [handleState, setHandleState] = useState('idle'); // 'idle' | 'checking' | 'available' | 'taken'

  useEffect(() => {
    setDisplayName(initialName || '');
  }, [initialName]);

  useEffect(() => {
    setPhone(initialPhone || '');
  }, [initialPhone]);

  useEffect(() => {
    setUpiId(initialUpiId || '');
  }, [initialUpiId]);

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

  const handleGallerySelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      setCropImageSrc(String(reader.result));
    };
    reader.onerror = () => {
      setError('Could not read selected image.');
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmCrop = async ({ blob, dataUrl }) => {
    setCropImageSrc(null);
    setUploadingPhoto(true);
    setError('');
    try {
      const uploadedUrl = await uploadCroppedAvatarBlob(
        blob,
        dataUrl,
        isCloudActive ? userId : null
      );
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setError(err.message || 'Could not process image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!displayName.trim() || (!isEditing && handleState === 'taken')) return;
    setSaving(true);
    setError('');
    try {
      const cleanedHandleSlug = (handle.trim() || displayName.trim())
        .replace(/^@+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '');
      const normalizedHandle = isEditing
        ? initialHandle || handle.trim()
        : `@${cleanedHandleSlug || 'user'}`;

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
    } finally {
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
          ) : null}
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
                  className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#0A0A0C] hover:opacity-90 disabled:opacity-50"
                >
                  <ImagePlus className="h-3 w-3" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Change photo'}</span>
                </button>

                {googleAvatarUrl && avatarUrl !== googleAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl(googleAvatarUrl)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Google photo</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="outlays-profile-name" className="mb-1 block text-xs font-medium text-zinc-400">
                Name
              </label>
              <input
                id="outlays-profile-name"
                type="text"
                autoComplete="name"
                placeholder="Your name"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (error) setError('');
                }}
                required
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-400">
                  Username
                </label>
                {isEditing ? (
                  <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                    <Lock className="h-2.5 w-2.5" /> Locked
                  </span>
                ) : (
                  <>
                    {handleState === 'available' && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#4ADE80]">
                        <Check className="h-2.5 w-2.5" /> Available
                      </span>
                    )}
                    {handleState === 'taken' && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#EF4444]">
                        <AlertCircle className="h-2.5 w-2.5" /> Taken
                      </span>
                    )}
                  </>
                )}
              </div>
              <input
                type="text"
                placeholder="@username"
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
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Email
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
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Phone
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
            <label className="mb-1 block text-xs font-medium text-zinc-400">
              UPI ID
            </label>
            <input
              type="text"
              placeholder="name@okaxis"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
            />
          </div>

          {isEditing && isCloudActive && onEnablePush && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <BellRing className="h-3.5 w-3.5" />
                  <span>Push Notifications</span>
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {pushSupportState === 'ios-install-required'
                    ? 'Add Outlays to Home Screen to enable'
                    : pushSupportState === 'denied'
                      ? 'Blocked in browser settings'
                      : pushSubscribed
                        ? 'Active on this device'
                        : 'Get expense & settle alerts on your phone'}
                </p>
              </div>
              {pushSupportState === 'denied' || pushSupportState === 'ios-install-required' || pushSubscribed ? (
                pushSubscribed ? (
                  <span className="shrink-0 rounded-full bg-[#4ADE80]/15 px-2.5 py-1 text-[11px] font-semibold text-[#4ADE80]">
                    Active
                  </span>
                ) : null
              ) : (
                <button
                  type="button"
                  onClick={onEnablePush}
                  className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-black hover:opacity-90"
                >
                  Enable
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

      <AvatarCropModal
        imageSrc={cropImageSrc}
        onCancel={() => setCropImageSrc(null)}
        onConfirm={handleConfirmCrop}
      />
    </div>
  );
}
