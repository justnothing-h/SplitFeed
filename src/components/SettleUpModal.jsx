import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Handshake,
  Smartphone,
  Banknote,
  ExternalLink,
  Copy,
  Check,
  QrCode,
  Send,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { rupeesToPaise, paiseToInputString, formatRupees } from '../engine/ledger.js';
import { buildUpiDeepLink, isValidUpiId } from '../engine/analytics.js';

const UPI_STORAGE_KEY = 'splitfeed_friend_upi_map_v1';

function loadSavedUpi(key) {
  try {
    const raw = localStorage.getItem(UPI_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[key] || '';
  } catch {
    return '';
  }
}

function saveLocalUpi(key, vpa) {
  try {
    const raw = localStorage.getItem(UPI_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[key] = vpa;
    localStorage.setItem(UPI_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage issues
  }
}

/**
 * Phase 4 Complete Settle Up Flow:
 * - Partial or Full settlement
 * - Real linked UPI IDs (saved on Profile & Friends in DB + localStorage)
 * - Scannable UPI QR Code (works on both desktop & mobile via GPay / PhonePe / Paytm)
 * - NPCI-compliant upi://pay deep link + WhatsApp request + Cash/Bank log
 */
export function SettleUpModal({
  isOpen,
  friend,
  user,
  netPaise,
  onClose,
  onConfirmSettle,
  onSaveUpi,
}) {
  const absNetPaise = Math.abs(netPaise || 0);
  const youOweFriend = (netPaise || 0) < 0;

  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState('upi'); // 'upi' | 'cash'
  const [upiId, setUpiId] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [launchedUpi, setLaunchedUpi] = useState(false);
  const [upiSavedFlash, setUpiSavedFlash] = useState(false);

  useEffect(() => {
    if (!isOpen || !friend) return;
    setAmountInput(paiseToInputString(absNetPaise));
    setMethod('upi');
    const initialVpa = youOweFriend
      ? friend.upiId || loadSavedUpi(friend.id)
      : user?.upiId || loadSavedUpi('__you__');
    setUpiId(initialVpa || '');
    setCopiedLink(false);
    setLaunchedUpi(false);
    setUpiSavedFlash(false);
  }, [isOpen, friend, user?.upiId, absNetPaise, youOweFriend]);

  const settlePaise = rupeesToPaise(amountInput);
  const isPartial = settlePaise > 0 && settlePaise < absNetPaise;
  const isValidAmount = settlePaise > 0 && settlePaise <= absNetPaise;
  const hasValidUpi = isValidUpiId(upiId);

  const upiLink =
    isValidAmount && hasValidUpi
      ? buildUpiDeepLink({
          upiId: upiId.trim(),
          payeeName: youOweFriend ? friend?.name : user?.name || 'SplitFeed',
          amountPaise: settlePaise,
          note: `SplitFeed settle with ${friend?.name || 'Friend'}`,
        })
      : '';

  useEffect(() => {
    let active = true;
    if (!upiLink || method !== 'upi') {
      setQrDataUrl('');
      return () => {
        active = false;
      };
    }

    QRCode.toDataURL(upiLink, {
      width: 196,
      margin: 1,
      color: {
        dark: '#0A0A0C',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [upiLink, method]);

  if (!isOpen || !friend || absNetPaise === 0) return null;

  const persistUpi = (vpaValue) => {
    const clean = (vpaValue || '').trim();
    if (!clean) return;
    saveLocalUpi(youOweFriend ? friend.id : '__you__', clean);
    onSaveUpi?.({
      friendId: friend.id,
      upiId: clean,
      isOwnUpi: !youOweFriend,
    });
  };

  const handleSaveUpiClick = () => {
    if (!hasValidUpi) return;
    persistUpi(upiId);
    setUpiSavedFlash(true);
    setTimeout(() => setUpiSavedFlash(false), 1800);
  };

  const handleCopyUpi = async () => {
    if (!upiLink) return;
    persistUpi(upiId);
    try {
      await navigator.clipboard.writeText(upiLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const whatsappUrl = upiLink
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hey ${friend.name}, please settle ${formatRupees(settlePaise)} on SplitFeed.\nUPI ID: ${upiId.trim()}\nPay link: ${upiLink}`
      )}`
    : '';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValidAmount) return;
    if (method === 'upi' && hasValidUpi) {
      persistUpi(upiId);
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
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
                  className="rounded-full bg-white px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#0A0A0C]"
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
              {!isValidAmount ? (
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
              <Smartphone className="h-3.5 w-3.5" /> UPI / QR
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

          {/* Real UPI Linking + Live QR Code */}
          {method === 'upi' && (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#141518] p-3.5">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="font-mono-num text-[10px] uppercase text-zinc-400">
                    {youOweFriend
                      ? `${friend.name.toUpperCase()}'S UPI ID`
                      : 'YOUR UPI ID (TO RECEIVE)'}
                  </label>
                  {upiSavedFlash && (
                    <span className="font-mono-num text-[9.5px] font-semibold text-[#A3E635]">
                      Saved
                    </span>
                  )}
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="name@okaxis / 9811042108@ybl"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#0A0A0C] px-3 py-2 font-mono-num text-xs text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!hasValidUpi}
                    onClick={handleSaveUpiClick}
                    className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 font-mono-num text-[10.5px] font-bold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>

              {!hasValidUpi ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-[#0A0A0C] px-3 py-2.5 text-[11px] text-zinc-400">
                  <QrCode className="h-4 w-4 shrink-0 text-zinc-500" />
                  <span>
                    Enter a valid UPI ID (e.g. <code className="text-zinc-200">name@okaxis</code>) to generate a live UPI QR code &amp; payment link.
                  </span>
                </div>
              ) : (
                <>
                  {/* Scannable UPI QR Code */}
                  {qrDataUrl && (
                    <div className="flex flex-col items-center rounded-xl border border-white/[0.08] bg-[#0A0A0C] p-3">
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR Code for ${formatRupees(settlePaise)}`}
                        className="h-36 w-36 rounded-lg bg-white p-1.5"
                      />
                      <p className="mt-2 font-mono-num text-[10px] text-zinc-400">
                        Scan with <strong className="text-white">GPay • PhonePe • Paytm</strong> ({formatRupees(settlePaise)})
                      </p>
                    </div>
                  )}

                  {/* Deep Link / Share Actions */}
                  <div className="flex flex-wrap gap-2">
                    {youOweFriend && (
                      <a
                        href={upiLink}
                        onClick={() => {
                          persistUpi(upiId);
                          setLaunchedUpi(true);
                        }}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#A3E635]/40 bg-[#A3E635]/15 py-2 font-mono-num text-[11px] font-bold text-[#A3E635] hover:bg-[#A3E635]/25"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open UPI App</span>
                      </a>
                    )}

                    {!youOweFriend && whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => persistUpi(upiId)}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#A3E635]/40 bg-[#A3E635]/15 py-2 font-mono-num text-[11px] font-bold text-[#A3E635] hover:bg-[#A3E635]/25"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Request via WhatsApp</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={handleCopyUpi}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-zinc-200 hover:bg-white/[0.1]"
                    >
                      {copiedLink ? (
                        <Check className="h-3.5 w-3.5 text-[#A3E635]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedLink ? 'Copied UPI Link' : 'Copy UPI Link'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!isValidAmount}
            className={`brutal-btn flex w-full items-center justify-center gap-2 rounded-xl py-3 font-display text-sm font-bold disabled:opacity-40 ${
              launchedUpi
                ? 'bg-[#A3E635] text-[#0A0A0C]'
                : 'bg-white text-[#0A0A0C]'
            }`}
          >
            <Handshake className="h-4 w-4" />
            <span>
              {launchedUpi
                ? `I Paid • Record Settlement (${formatRupees(settlePaise)})`
                : `Record ${isPartial ? 'Partial ' : ''}Settlement (${formatRupees(settlePaise)})`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
