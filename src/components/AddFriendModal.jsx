import React, { useState } from 'react';
import { X } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FUNKY_AVATARS, ACCENT_COLORS } from '../data/demoData.js';

export function AddFriendModal({ isOpen, onClose, onAddFriend }) {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [avatarId, setAvatarId] = useState('alien');
  const [accentColor, setAccentColor] = useState('#00F0FF');

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAddFriend({
      id: `friend-${Date.now()}`,
      name: name.trim(),
      handle: handle.trim() || `@${name.trim().toLowerCase().replace(/\s+/g, '')}`,
      avatarId,
      accentColor,
    });
    setName('');
    setHandle('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="animate-sheet-up w-full max-w-md rounded-t-2xl border border-[#232736] bg-[#0E1017] p-4 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#232736] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-bold uppercase tracking-widest text-[#00F0FF]">
              NEW STORY NODE
            </span>
            <h2 className="font-display text-lg font-bold text-white">+ Add Friend</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#232736] bg-[#141722] p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Live Logo Preview */}
          <div className="flex items-center gap-4 rounded-xl border border-[#232736] bg-[#12141D] p-3">
            <div
              className="rounded-full p-[3px]"
              style={{ border: `2px dashed ${accentColor}` }}
            >
              <FunkyLogo avatarId={avatarId} accentColor={accentColor} size={52} />
            </div>
            <div>
              <p className="text-sm font-bold text-white">{name.trim() || 'Friend Name'}</p>
              <p className="font-mono-num text-[11px] text-slate-400">
                {handle.trim() || '+91 98XXX XXXXX'}
              </p>
              <span className="mt-1 inline-block rounded-full border border-[#2A3042] bg-[#1A1D29] px-2 py-0.5 font-mono-num text-[10px] text-slate-400">
                ₹0
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                FRIEND NAME *
              </label>
              <input
                type="text"
                placeholder="e.g., Rohan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
                PHONE, EMAIL OR @HANDLE
              </label>
              <input
                type="text"
                placeholder="+91 98765 43210 or email"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 font-mono-num text-xs text-white placeholder:text-slate-500 focus:border-[#00F0FF] focus:outline-none"
              />
            </div>
          </div>

          <p className="rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 text-[11px] leading-snug text-slate-400">
            <span className="font-mono-num font-bold text-[#00F0FF]">SHADOW PROFILE READY:</span>{' '}
            Add anyone even if they haven&apos;t signed up yet. Their ledger auto-links when they
            log in with this phone, email, or handle.
          </p>

          {/* Funky Minimal Logo Picker */}
          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-bold uppercase text-slate-400">
              PICK FUNKY MINIMAL LOGO
            </label>
            <div className="grid grid-cols-4 gap-2">
              {FUNKY_AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setAvatarId(av.id)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition-all ${
                    avatarId === av.id
                      ? 'border-[#00F0FF] bg-[#00F0FF]/10'
                      : 'border-[#232736] bg-[#12141D] hover:border-slate-600'
                  }`}
                >
                  <FunkyLogo avatarId={av.id} accentColor={accentColor} size={32} />
                  <span className="font-mono-num text-[9px] text-slate-300">{av.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Accent Color Picker */}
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
                  aria-label={`Select color ${color}`}
                />
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={!name.trim()}
            className="brutal-btn w-full rounded-xl border border-[#00F0FF] bg-[#00F0FF] py-3 font-display text-sm font-bold uppercase tracking-wider text-[#090A0F] shadow-[3px_3px_0px_#232736] disabled:opacity-50"
          >
            Add Friend to Stories
          </button>
        </form>
      </div>
    </div>
  );
}
