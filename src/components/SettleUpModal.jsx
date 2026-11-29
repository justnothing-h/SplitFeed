import React, { useState, useEffect } from 'react';
import {
  X,
  Handshake,
  Smartphone,
  Banknote,
  ExternalLink,
  Copy,
  Check,
  Send,
  Lock,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { rupeesToPaise, paiseToInputString, formatRupees } from '../engine/ledger.js';
import {
  buildUpiDeepLink,
  isValidUpiId,
  canSettleCash,
  evaluateSettlementGate,
} from '../engine/analytics.js';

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
 * Phase 4 Verified Settle Up Flow (No QR Code for NPCI / Payment-App Security):
 * - Pay directly using verified UPI ID (Copy UPI ID / Open UPI App / WhatsApp Request)
 * - 1-Tap Settlement stays BLOCKED until payment status is explicitly confirmed as done
 * - Cash settlement ownership belongs solely to the person being paid (netPaise > 0)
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
  const cashAllowed = canSettleCash(netPaise);

  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState('upi'); // 'upi' | 'cash'
  const [upiId, setUpiId] = useState('');
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [upiInitiated, setUpiInitiated] = useState(false);
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [upiRef, setUpiRef] = useState('');
  const [upiSavedFlash, setUpiSavedFlash] = useState(false);

  useEffect(() => {
    if (!isOpen || !friend) return;
    setAmountInput(paiseToInputString(absNetPaise));
    setMethod('upi');
    const initialVpa = youOweFriend
      ? friend.upiId || loadSavedUpi(friend.id)
      : user?.upiId || loadSavedUpi('__you__');
    setUpiId(initialVpa || '');
    setCopiedVpa(false);
    setUpiInitiated(false);
    setUpiConfirmed(false);
    setCashConfirmed(false);
    setUpiRef('');
    setUpiSavedFlash(false);
  }, [isOpen, friend, user?.upiId, absNetPaise, youOweFriend]);

  // Reset confirmation whenever amount, UPI ID, or method changes
  useEffect(() => {
    setUpiConfirmed(false);
    setCashConfirmed(false);
  }, [amountInput, upiId, method]);

  const settlePaise = rupeesToPaise(amountInput);
  const isPartial = settlePaise > 0 && settlePaise < absNetPaise;
  const isValidAmount = settlePaise > 0 && settlePaise <= absNetPaise;
  const hasValidUpi = isValidUpiId(upiId);

  const gate = evaluateSettlementGate({
    method,
    netPaise,
    settlePaise,
    upiId,
    upiConfirmed,
    cashConfirmed,
  });

  const upiLink =
    isValidAmount && hasValidUpi
      ? buildUpiDeepLink({
          upiId: upiId.trim(),
          payeeName: youOweFriend ? friend?.name : user?.name || 'SplitFeed',
          amountPaise: settlePaise,
          note: `SplitFeed settle with ${friend?.name || 'Friend'}`,
        })
      : '';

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

  const handleCopyUpiId = async () => {
    if (!hasValidUpi) return;
    const cleanVpa = upiId.trim();
    persistUpi(cleanVpa);
    setUpiInitiated(true);
    try {
      await navigator.clipboard.writeText(cleanVpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const whatsappUrl = hasValidUpi
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hey ${friend.name}, please settle ${formatRupees(settlePaise)} on SplitFeed via UPI ID: ${upiId.trim()}`
      )}`
    : '';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!gate.allowed) return;
    if (method === 'upi' && hasValidUpi) {
      persistUpi(upiId);
    }
    onConfirmSettle({
      friend,
      netPaise,
      settlePaise,
      method,
      upiId: upiId.trim(),
      upiConfirmed: method === 'upi' ? upiConfirmed : false,
      cashConfirmed: method === 'cash' ? cashConfirmed : false,
      upiRef: upiRef.trim(),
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
                {youOweFriend
                  ? `YOU OWE ${friend.name.toUpperCase()}`
                  : `${friend.name.toUpperCase()} OWES YOU`}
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

          {/* Method Toggle: Direct UPI Transfer vs Payee-Only Cash */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#141518] p-1">
              <button
                type="button"
                onClick={() => setMethod('upi')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-mono-num text-xs font-bold ${
                  method === 'upi' ? 'bg-white text-[#0A0A0C]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> UPI Transfer
              </button>
              <button
                type="button"
                disabled={!cashAllowed}
                onClick={() => {
                  if (cashAllowed) setMethod('cash');
                }}
                title={
                  cashAllowed
                    ? 'Mark Cash received (you are being paid)'
                    : `Ownership belongs solely to ${friend.name} (person being paid)`
                }
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-mono-num text-xs font-bold ${
                  !cashAllowed
                    ? 'cursor-not-allowed text-zinc-600'
                    : method === 'cash'
                      ? 'bg-white text-[#0A0A0C]'
                      : 'text-zinc-400 hover:text-white'
                }`}
              >
                {cashAllowed ? (
                  <Banknote className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-zinc-600" />
                )}
                <span>Cash</span>
              </button>
            </div>
            {!cashAllowed && (
              <p className="px-1 font-mono-num text-[10px] text-zinc-400">
                Cash ownership belongs solely to <strong className="text-zinc-200">{friend.name}</strong> (the person you are paying). Complete direct UPI transfer below to unlock 1-tap settlement.
              </p>
            )}
          </div>

          {/* Payee Cash Receipt Confirmation (only unlocked when netPaise > 0) */}
          {method === 'cash' && cashAllowed && (
            <div
              className={`rounded-2xl border p-3.5 transition-colors ${
                cashConfirmed
                  ? 'border-[#A3E635]/50 bg-[#A3E635]/10'
                  : 'border-[#EF4444]/30 bg-[#141518]'
              }`}
            >
              <span
                className={`flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase ${
                  cashConfirmed ? 'text-[#A3E635]' : 'text-zinc-300'
                }`}
              >
                {cashConfirmed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#A3E635]" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#EF4444]" />
                )}
                {cashConfirmed
                  ? 'CASH PAYMENT COMPLETELY RECEIVED'
                  : 'SETTLEMENT BLOCKED UNTIL CASH IS RECEIVED'}
              </span>
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0A0A0C] px-3 py-2.5 text-xs text-zinc-200 hover:border-white/20">
                <input
                  type="checkbox"
                  checked={cashConfirmed}
                  onChange={(e) => setCashConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#A3E635]"
                />
                <span>
                  I confirm cash payment of {formatRupees(settlePaise)} from {friend.name} is completely done
                </span>
              </label>
            </div>
          )}

          {/* Direct UPI ID Transfer (No QR Code for Security) */}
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
                  <Smartphone className="h-4 w-4 shrink-0 text-zinc-500" />
                  <span>
                    Enter a valid UPI ID (e.g. <code className="text-zinc-200">name@okaxis</code>). Pay directly by UPI ID inside GPay / PhonePe / Paytm (no QR used for security).
                  </span>
                </div>
              ) : (
                <>
                  {/* Direct UPI Transfer Card (No QR) */}
                  <div className="rounded-xl border border-white/[0.08] bg-[#0A0A0C] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono-num text-[9.5px] uppercase text-zinc-500">
                          {youOweFriend ? 'PAY DIRECTLY IN UPI APP TO' : 'SHARE YOUR UPI ID TO RECEIVE'}
                        </span>
                        <p className="truncate font-mono-num text-xs font-bold text-white">
                          {upiId.trim()}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono-num text-xs font-bold text-[#A3E635]">
                        {formatRupees(settlePaise)}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleCopyUpiId}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#A3E635]/40 bg-[#A3E635]/15 py-2 font-mono-num text-[11px] font-bold text-[#A3E635] hover:bg-[#A3E635]/25"
                      >
                        {copiedVpa ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedVpa ? 'Copied UPI ID' : 'Copy UPI ID'}</span>
                      </button>

                      {youOweFriend && upiLink && (
                        <a
                          href={upiLink}
                          onClick={() => {
                            persistUpi(upiId);
                            setUpiInitiated(true);
                          }}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-zinc-200 hover:bg-white/[0.1]"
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
                          onClick={() => {
                            persistUpi(upiId);
                            setUpiInitiated(true);
                          }}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-zinc-200 hover:bg-white/[0.1]"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>WhatsApp UPI ID</span>
                        </a>
                      )}
                    </div>

                    {!upiInitiated && (
                      <button
                        type="button"
                        onClick={() => {
                          persistUpi(upiId);
                          setUpiInitiated(true);
                        }}
                        className="mt-2 w-full rounded-lg border border-white/[0.08] bg-white/[0.03] py-1.5 font-mono-num text-[10px] font-semibold text-zinc-300 hover:bg-white/[0.08]"
                      >
                        Already Paid via UPI ID → Confirm Status
                      </button>
                    )}
                  </div>

                  {/* Strict Payment Status Verification Gate */}
                  <div
                    className={`rounded-xl border p-3 transition-colors ${
                      upiConfirmed
                        ? 'border-[#A3E635]/50 bg-[#A3E635]/10'
                        : 'border-[#EF4444]/30 bg-[#0A0A0C]'
                    }`}
                  >
                    <span
                      className={`flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase ${
                        upiConfirmed ? 'text-[#A3E635]' : 'text-zinc-300'
                      }`}
                    >
                      {upiConfirmed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#A3E635]" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-[#EF4444]" />
                      )}
                      {upiConfirmed
                        ? 'PAYMENT CONFIRMED (UPI TRANSFER)'
                        : upiInitiated
                          ? 'CONFIRM UPI PAYMENT STATUS'
                          : 'SETTLEMENT BLOCKED UNTIL PAID'}
                    </span>

                    {upiInitiated ? (
                      <div className="mt-2.5 space-y-2">
                        <input
                          type="text"
                          placeholder="UPI Ref / UTR (optional, e.g. 432198765432)"
                          value={upiRef}
                          onChange={(e) => setUpiRef(e.target.value)}
                          className="w-full rounded-lg border border-white/[0.08] bg-[#141518] px-2.5 py-1.5 font-mono-num text-[11px] text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
                        />

                        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.08] bg-[#141518] px-2.5 py-2 text-xs text-zinc-200 hover:border-white/20">
                          <input
                            type="checkbox"
                            checked={upiConfirmed}
                            onChange={(e) => setUpiConfirmed(e.target.checked)}
                            className="h-4 w-4 accent-[#A3E635]"
                          />
                          <span>
                            I confirm {formatRupees(settlePaise)} UPI transfer succeeded
                          </span>
                        </label>
                      </div>
                    ) : (
                      <p className="mt-1.5 font-mono-num text-[10.5px] text-zinc-400">
                        Copy the UPI ID and pay directly inside your payment app (GPay / PhonePe / Paytm), or open your UPI app, then confirm payment succeeded to unlock settlement.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!gate.allowed}
            className={`brutal-btn flex w-full items-center justify-center gap-2 rounded-xl py-3 font-display text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
              gate.allowed ? 'bg-[#A3E635] text-[#0A0A0C]' : 'bg-white text-[#0A0A0C]'
            }`}
          >
            {gate.allowed ? <Handshake className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            <span>
              {!gate.allowed
                ? '1-Tap Settle Locked • Complete Payment First'
                : `1-Tap Settle (${formatRupees(settlePaise)})`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
