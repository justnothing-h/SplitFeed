import React, { useState, useEffect, useRef } from 'react';
import { X, Search, Check, UserPlus, ImagePlus } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FUNKY_AVATARS, ACCENT_COLORS } from '../data/demoData.js';
import { searchRegisteredUsers } from '../lib/cloudAdapter.js';
import { compressImageFile } from '../lib/avatarUpload.js';

/**
 * Add Friend Modal:
 * - In Cloud Mode: searches live registered SplitFeed users first (with Google/custom profile pictures!)
 * - Fallback: create a Shadow/Local friend with optional gallery photo or SVG logo.
 */
export function AddFriendModal({ isOpen, onClose, onAddFriend, isCloudActive = false }) {
  const fileInputRef = useRef(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [avatarId, setAvatarId] = useState('alien');
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [accentColor, setAccentColor] = useState('#E4E4E7');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!isOpen || !isCloudActive) {
      setDirectoryResults([]);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const results = await searchRegisteredUsers(directoryQuery);
      if (!cancelled) {
        setDirectoryResults(results);
        setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, isCloudActive, directoryQuery]);

  if (!isOpen) return null;

  const handleSelectRegistered = async (userRow) => {
    if (userRow.alreadyAdded) return;
    await onAddFriend({
      id: `friend-${Date.now()}`,
      name: userRow.displayName,
      handle: userRow.contactHint || userRow.handle,
      avatarId: userRow.avatarId,
      avatarUrl: userRow.avatarUrl || null,
      accentColor: userRow.accentColor,
      linkedUserId: userRow.userId,
    });
    setDirectoryQuery('');
    onClose();
  };

  const handleFriendPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl } = await compressImageFile(file, 160, 0.8);
      setAvatarUrl(dataUrl);
    } catch {
      // Ignore invalid image
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmitShadow = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onAddFriend({
      id: `friend-${Date.now()}`,
      name: name.trim(),
      handle: handle.trim() || `@${name.trim().toLowerCase().replace(/\s+/g, '')}`,
      avatarId,
      avatarUrl,
      accentColor,
    });
    setName('');
    setHandle('');
    setAvatarUrl(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-[#0F1013] p-4 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              {isCloudActive ? 'VERIFIED DIRECTORY OR SHADOW' : 'NEW FRIEND'}
            </span>
            <h2 className="font-display text-lg font-bold text-white">+ Add Friend</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Registered Users Directory (Cloud Mode) */}
        {isCloudActive && (
          <div className="mt-4 space-y-2.5 border-b border-white/[0.06] pb-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={directoryQuery}
                onChange={(e) => setDirectoryQuery(e.target.value)}
                placeholder="Search registered friends by name, @handle, email..."
                autoFocus
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] py-2 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
              />
            </div>

            <div className="max-h-44 space-y-1.5 overflow-y-auto">
              {searching ? (
                <p className="py-2 text-center font-mono-num text-[10px] text-zinc-500">
                  SEARCHING...
                </p>
              ) : directoryResults.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-zinc-500">
                  No registered user matched. Add them as a Shadow Profile below.
                </p>
              ) : (
                directoryResults.map((u) => (
                  <div
                    key={u.userId}
                    className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#141518] px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FunkyLogo
                        avatarId={u.avatarId}
                        avatarUrl={u.avatarUrl}
                        accentColor={u.accentColor}
                        size={30}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          {u.displayName}
                        </p>
                        <p className="truncate font-mono-num text-[10px] text-zinc-400">
                          {u.handle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={u.alreadyAdded}
                      onClick={() => handleSelectRegistered(u)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-mono-num text-[10px] font-bold ${
                        u.alreadyAdded
                          ? 'bg-white/[0.05] text-zinc-500'
                          : 'bg-white text-[#0A0A0C] hover:opacity-90'
                      }`}
                    >
                      {u.alreadyAdded ? (
                        <>
                          <Check className="h-3 w-3" /> ADDED
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3 w-3" /> ADD
                        </>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Shadow / Local Friend Form */}
        <form onSubmit={handleSubmitShadow} className="mt-4 space-y-3.5">
          {isCloudActive && (
            <p className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
              OR CREATE SHADOW PROFILE
            </p>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                NAME *
              </label>
              <input
                type="text"
                placeholder="Rohan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-semibold uppercase text-zinc-400">
                PHONE, EMAIL OR @HANDLE
              </label>
              <input
                type="text"
                placeholder="9876543210 or email"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FunkyLogo
                avatarId={avatarId}
                avatarUrl={avatarUrl}
                accentColor={accentColor}
                size={34}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFriendPhoto}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 font-mono-num text-[10px] text-zinc-200 hover:border-white/30"
              >
                <ImagePlus className="h-3 w-3" />
                <span>{avatarUrl ? 'CHANGE PHOTO' : 'GALLERY PHOTO'}</span>
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(null)}
                  className="font-mono-num text-[10px] text-zinc-400 hover:text-white"
                >
                  SVG
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {FUNKY_AVATARS.map((av) => (
              <button
                key={av.id}
                type="button"
                onClick={() => {
                  setAvatarId(av.id);
                  setAvatarUrl(null);
                }}
                className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-colors ${
                  !avatarUrl && avatarId === av.id
                    ? 'border-white bg-white/[0.06]'
                    : 'border-white/[0.06] bg-[#141518]'
                }`}
              >
                <FunkyLogo avatarId={av.id} accentColor={accentColor} size={26} />
                <span className="font-mono-num text-[8.5px] text-zinc-400">{av.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {ACCENT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setAccentColor(color)}
                className={`h-6 w-6 rounded-full border-2 transition-transform ${
                  accentColor === color ? 'scale-110 border-white' : 'border-transparent'
                }`}
                style={{ backgroundColor: color }}
                aria-label={`Select color ${color}`}
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={!name.trim()}
            className="brutal-btn w-full rounded-xl bg-white py-2.5 font-display text-xs font-bold uppercase tracking-wider text-[#0A0A0C] disabled:opacity-40"
          >
            Add Friend
          </button>
        </form>
      </div>
    </div>
  );
}
