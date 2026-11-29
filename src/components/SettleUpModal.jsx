import React, { useState, useEffect } from 'react';
import { X, Handshake, Smartphone, Banknote, ExternalLink, Copy, Check } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { rupeesToPaise, paiseToInputString, formatRupees } from '../engine/ledger.js';
import { buildUpiDeepLink } from '../engine/analytics.js';

const UPI_STORAGE_KEY = 'splitfeed_friend_upi_map_v1';

function loadSavedUpi(friendId) {
  try {
    const raw = localStorage.getItem(UPI_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[friendId] || '';
  } catch {
    return '';
  }
}

function saveFriendUpi(friendId, vpa) {
  try {
    const raw = localStorage.getItem(UPI_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[friendId] = vpa;
    localStorage.setItem(UPI_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage issues
  }
}

/**
 * Phase 4 Complete Settle Up Flow:
 * - Supports Partial or Full settlement
 * - UPI Deep-Link helper (`upi://pay?...`) + Copy UPI Link + Cash / Bank log
 */
export function SettleUpModal({
  isOpen,
  friend,
  netPaise,
  onClose,
  onConfirmSettle,
}) {
  const absNetPaise = Math.abs(netPaise || 0);
  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState('upi'); // 'upi' | 'cash'
  const [upiId, setUpiId] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!isOpen || !friend) return;
    setAmountInput(paiseToInputString(absNetPaise));
    setMethod('upi');
    setUpiId(loadSavedUpi(friend.id));
    setCopiedLink(false);
  }, [isOpen, friend, absNetPaise]);

  if (!isOpen || !friend || absNetPaise === 0) return null;

  const settlePaise = rupeesToPaise(amountInput);
  const isPartial = settlePaise > 0 && settlePaise < absNetPaise;
  const isValid = settlePaise > 0 && settlePaise <= absNetPaise;
  const youOweFriend = netPaise < 0;

  const upiLink = buildUpiDeepLink({
    upiId: upiId || 'friend@upi',
    payeeName: youOweFriend ? friend.name : 'You',
    amountPaise: settlePaise,
    note: `SplitFeed settle with ${friend.name}`,
  });

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValid) return;
    if (method === 'upi' && upiId.trim()) {
      saveFriendUpi(friend.id, upiId.trim());
    }
    onConfirmSettle({
      friend,
      netPaise,
      settlePaise,
      method,
      upiId: upiId.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-white/10 bg-[#0F1013] p-4 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div className="flex items-center gap-2.5">
            <FunkyLogo
              avatarId={friend.avatarId}
              avatarUrl={friend.avatarUrl}
              accentColor={friend.accentColor}
              size={36}
            />
            <div>
              <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-400">
                {youOweFriend ? `YOU OWE ${friend.name.toUpperCase()}` : `${friend.name.toUpperCase()} OWES YOU`}
              </span>
              <h2 className="font-display text-base font-bold text-white">
                Settle with {friend.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Amount Input + Quick Partial/Full Pills */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#141518] p-3.5">
            <div className="flex items-center justify-between">
              <label className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                SETTLEMENT AMOUNT (₹)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAmountInput(paiseToInputString(Math.floor(absNetPaise / 2)))}
                  className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300 hover:text-white"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => setAmountInput(paiseToInputString(absNetPaise))}
                  className="rounded-full bg-white text-[#0A0A0C] px-2 py-0.5 font-mono-num text-[10px] font-bold"
                >
                  FULL
                </button>
              </div>
            </div>

            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-pixel text-2xl text-zinc-400">₹</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                autoFocus
                className="w-full bg-transparent font-pixel text-3xl text-white focus:outline-none"
              />
            </div>

            <p className="mt-1.5 font-mono-num text-[10.5px] text-zinc-400">
              {!isValid ? (
                <span className="text-[#EF4444]">
                  Enter between ₹0.01 and {formatRupees(absNetPaise)}
                </span>
              ) : isPartial ? (
                <span>
                  Partial settlement • Remaining balance:{' '}
                  <strong className="text-white">
                    {formatRupees(absNetPaise - settlePaise)}
                  </strong>
                </span>
              ) : (
                <span className="text-[#A3E635]">
                  Full settlement • Story ring turns Grey (₹0)
                </span>
              )}
            </p>
          </div>

          {/* Method Toggle: UPI vs Cash */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#141518] p-1">
            <button
              type="button"
              onClick={() => setMethod('upi')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-mono-num text-xs font-bold ${
                method === 'upi' ? 'bg-white text-[#0A0A0C]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" /> UPI App
            </button>
            <button
              type="button"
              onClick={() => setMethod('cash')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-mono-num text-xs font-bold ${
                method === 'cash' ? 'bg-white text-[#0A0A0C]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Banknote className="h-3.5 w-3.5" /> Cash / Bank
            </button>
          </div>

          {/* UPI Deep-Link Helper */}
          {method === 'upi' && (
            <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#141518] p-3.5">
              <div>
                <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-400">
                  {youOweFriend ? `${friend.name.toUpperCase()}'S UPI ID` : 'YOUR UPI ID (FOR REQUEST LINK)'}
                </label>
                <input
                  type="text"
                  placeholder="name@okaxis / 9811042108@ybl"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0A0A0C] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
                />
              </div>

              <div className="flex gap-2">
                {youOweFriend && isValid && (
                  <a
                    href={upiLink}
                    onClick={() => {
                      if (upiId.trim()) saveFriendUpi(friend.id, upiId.trim());
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-white hover:bg-white/[0.1]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open UPI App</span>
                  </a>
                )}

                <button
                  type="button"
                  disabled={!isValid}
                  onClick={handleCopyUpi}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-40"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-[#A3E635]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Copied UPI Link' : 'Copy UPI Link'}</span>
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={!isValid}
            className="brutal-btn flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 font-display text-sm font-bold text-[#0A0A0C] disabled:opacity-40"
          >
            <Handshake className="h-4 w-4" />
            <span>
              Record {isPartial ? 'Partial ' : ''}Settlement ({formatRupees(settlePaise)})
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
