import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Smartphone,
  Banknote,
  ArrowRight,
  Check,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { UpiQrCard } from './UpiQrCard.jsx';
import { rupeesToPaise, paiseToInputString, formatRupees } from '../engine/ledger.js';
import { canSettleCash } from '../engine/analytics.js';
import { getFirstName } from '../engine/immutableLedger.js';
import {
  SUPPORTED_UPI_APPS,
  isValidUpiId,
  generateTransactionRef,
  resolveUpiQrSelection,
  buildUpiAppHandoffUri,
  initiateUpiHandoff,
} from '../engine/upiPayment.js';

const UPI_STORAGE_KEY = 'outlays_friend_upi_map_v1';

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
 * Minimal 60-30-10 Settlement Modal:
 * - Full vs Custom amount
 * - If payee UPI ID is missing -> prompts for UPI ID first, saves it, then proceeds to next step
 * - If UPI ID is available -> clicking Settle opens a clean UPI app chooser prompt (PhonePe, GPay, Paytm, BHIM, Other)
 * - Supports per-member split settlement (`sourceExpenseId` + `splitMemberId`) as well as overall friend settlement
 */
export function SettleUpModal({
  isOpen,
  friend,
  user,
  netPaise,
  fixedAmountPaise = null,
  sourceExpenseId = null,
  splitMemberId = null,
  sourceTitle = '',
  onClose,
  onConfirmSettle,
  onSaveUpi,
}) {
  const absNetPaise = Math.max(0, fixedAmountPaise || Math.abs(netPaise || 0));
  const youOweFriend = (netPaise || 0) < 0;
  const cashAllowed = canSettleCash(netPaise);
  const firstName = getFirstName(friend?.name);

  const [amountMode, setAmountMode] = useState('full'); // 'full' | 'custom'
  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState('upi'); // 'upi' | 'cash'
  const [upiId, setUpiId] = useState('');
  const [upiStepComplete, setUpiStepComplete] = useState(false);
  const [showAppPrompt, setShowAppPrompt] = useState(false);
  const [includeAmountInQr, setIncludeAmountInQr] = useState(true);
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [txRef, setTxRef] = useState('');
  const [handoffNotice, setHandoffNotice] = useState('');
  const handoffMonitorRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !friend) {
      handoffMonitorRef.current?.();
      handoffMonitorRef.current = null;
      return;
    }
    setAmountMode('full');
    setAmountInput(paiseToInputString(absNetPaise));
    setMethod('upi');
    const initialVpa = youOweFriend
      ? friend.upiId || loadSavedUpi(friend.id)
      : user?.upiId || loadSavedUpi('__you__');
    const cleaned = (initialVpa || '').trim();
    setUpiId(cleaned);
    setUpiStepComplete(isValidUpiId(cleaned));
    setShowAppPrompt(false);
    setIncludeAmountInQr(true);
    setCashConfirmed(false);
    setHandoffNotice('');
    setTxRef(generateTransactionRef('OL'));
    return () => {
      handoffMonitorRef.current?.();
      handoffMonitorRef.current = null;
    };
  }, [isOpen, friend, user?.upiId, absNetPaise, youOweFriend]);

  const settlePaise =
    amountMode === 'full' ? absNetPaise : rupeesToPaise(amountInput);
  const isValidAmount = settlePaise > 0 && settlePaise <= absNetPaise;
  const hasValidUpi = isValidUpiId(upiId);

  const { dynamicUri, staticUri, selectedUri } = hasValidUpi
    ? resolveUpiQrSelection({
        upiId: upiId.trim(),
        payeeName: youOweFriend ? friend?.name : user?.name || 'Outlays',
        amountPaise: isValidAmount ? settlePaise : 0,
        note: sourceTitle ? `Outlays ${sourceTitle}` : `Outlays settle ${firstName}`,
        txRef,
        includeAmountInQr,
      })
    : { dynamicUri: '', staticUri: '', selectedUri: '' };

  const persistUpi = useCallback(
    (vpaToSave) => {
      const clean = vpaToSave.trim();
      if (!isValidUpiId(clean)) return;
      saveLocalUpi(youOweFriend ? friend.id : '__you__', clean);
      onSaveUpi?.({
        friendId: youOweFriend ? friend.id : null,
        upiId: clean,
        isOwnUpi: !youOweFriend,
      });
    },
    [friend, youOweFriend, onSaveUpi]
  );

  if (!isOpen || !friend) return null;

  const handleSaveMissingUpi = (e) => {
    e.preventDefault();
    if (!hasValidUpi) return;
    persistUpi(upiId);
    setUpiStepComplete(true);
  };

  const handlePrimarySettleClick = () => {
    if (!isValidAmount) return;
    if (method === 'cash') {
      if (!cashAllowed || !cashConfirmed) return;
      onConfirmSettle({
        friend,
        netPaise,
        settlePaise,
        method: 'cash',
        cashConfirmed: true,
        txRef,
        sourceExpenseId,
        splitMemberId,
      });
      return;
    }

    if (!hasValidUpi || !upiStepComplete) return;
    if (youOweFriend) {
      setShowAppPrompt(true);
    } else {
      onConfirmSettle({
        friend,
        netPaise,
        settlePaise,
        method: 'upi',
        upiId: upiId.trim(),
        txRef,
        sourceExpenseId,
        splitMemberId,
      });
    }
  };

  const handleChooseUpiApp = (appId) => {
    const standardUri = dynamicUri || selectedUri || staticUri;
    if (!standardUri) {
      setHandoffNotice('Enter a valid UPI ID and positive amount first.');
      return;
    }
    setHandoffNotice('');
    handoffMonitorRef.current?.();

    const handoffUri = buildUpiAppHandoffUri(appId, standardUri);
    const res = initiateUpiHandoff({
      appId,
      standardUri,
      onOpenUri: (url) => {
        try {
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.style.display = 'none';
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        } catch {
          try {
            window.location.assign(url);
          } catch {
            // Safe fallback if browser blocks custom URI scheme on desktop
          }
        }
      },
      onUnavailable: ({ reason }) => {
        setHandoffNotice(
          reason ||
            'Could not open that UPI app on this device. Try Any UPI App, or Save QR / Copy UPI ID.'
        );
      },
    });
    handoffMonitorRef.current = res.cancelMonitor || null;
    if (handoffUri) {
      persistUpi(upiId);
    }
  };

  const handleConfirmAfterUpi = () => {
    persistUpi(upiId);
    onConfirmSettle({
      friend,
      netPaise,
      settlePaise,
      method: 'upi',
      upiId: upiId.trim(),
      txRef,
      sourceExpenseId,
      splitMemberId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[26px] border border-white/10 bg-[#0A0A0D] p-5 shadow-2xl sm:rounded-[26px]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
          <div className="flex items-center gap-3">
            <FunkyLogo
              avatarId={friend.avatarId}
              avatarUrl={friend.avatarUrl}
              accentColor="#E4E4E7"
              size={38}
            />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {sourceTitle ? `Settle · ${sourceTitle}` : `Settle with ${firstName}`}
              </h2>
              <p className="text-xs text-zinc-400">
                {youOweFriend
                  ? `You owe ${firstName} ${formatRupees(absNetPaise)}`
                  : `${firstName} owes you ${formatRupees(absNetPaise)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Full vs Custom Amount */}
          <div className="rounded-2xl border border-white/10 bg-[#121216] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Amount</span>
              {!sourceExpenseId && (
                <div className="flex items-center gap-1 rounded-full bg-black p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAmountMode('full');
                      setAmountInput(paiseToInputString(absNetPaise));
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      amountMode === 'full' ? 'bg-white text-black' : 'text-zinc-400'
                    }`}
                  >
                    Full
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountMode('custom')}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      amountMode === 'custom' ? 'bg-white text-black' : 'text-zinc-400'
                    }`}
                  >
                    Custom
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono-num text-3xl font-bold text-zinc-400">₹</span>
              {amountMode === 'custom' && !sourceExpenseId ? (
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={paiseToInputString(absNetPaise)}
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  autoFocus
                  className="w-full bg-transparent font-mono-num text-3xl font-bold text-white focus:outline-none"
                />
              ) : (
                <span className="font-mono-num text-3xl font-bold text-white">
                  {paiseToInputString(absNetPaise)}
                </span>
              )}
            </div>
            {!isValidAmount && (
              <p className="mt-1.5 text-xs text-[#F87171]">
                Enter up to {formatRupees(absNetPaise)}
              </p>
            )}
          </div>

          {/* Method Tabs (show Cash only if creditor) */}
          {cashAllowed && (
            <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#121216] p-1">
              <button
                type="button"
                onClick={() => setMethod('upi')}
                className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
                  method === 'upi' ? 'bg-white text-black' : 'text-zinc-400'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>UPI</span>
              </button>
              <button
                type="button"
                onClick={() => setMethod('cash')}
                className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
                  method === 'cash' ? 'bg-white text-black' : 'text-zinc-400'
                }`}
              >
                <Banknote className="h-3.5 w-3.5" />
                <span>Cash</span>
              </button>
            </div>
          )}

          {/* Cash Confirmation */}
          {method === 'cash' && cashAllowed && (
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-[#121216] p-4 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={cashConfirmed}
                onChange={(e) => setCashConfirmed(e.target.checked)}
                className="h-4 w-4 accent-white"
              />
              <span>
                Received {formatRupees(settlePaise)} cash from {firstName}
              </span>
            </label>
          )}

          {/* UPI Flow */}
          {method === 'upi' && !upiStepComplete && (
            <form onSubmit={handleSaveMissingUpi} className="space-y-3 rounded-2xl border border-white/10 bg-[#121216] p-4">
              <label className="block text-xs font-medium text-zinc-400">
                {youOweFriend ? `Enter ${firstName}'s UPI ID` : 'Enter your UPI ID'}
              </label>
              <input
                type="text"
                placeholder="name@okaxis"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                autoFocus
                className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 font-mono-num text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!hasValidUpi}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-bold text-black disabled:opacity-40"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {method === 'upi' && upiStepComplete && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#121216] px-4 py-2.5">
                <span className="font-mono-num text-xs text-zinc-300">{upiId}</span>
                <button
                  type="button"
                  onClick={() => {
                    setUpiStepComplete(false);
                    setShowAppPrompt(false);
                  }}
                  className="text-xs font-medium text-zinc-400 hover:text-white"
                >
                  Change
                </button>
              </div>

              {!showAppPrompt ? (
                <UpiQrCard
                  upiId={upiId.trim()}
                  dynamicUri={dynamicUri}
                  staticUri={staticUri}
                  settlePaise={settlePaise}
                  includeAmountInQr={includeAmountInQr}
                  onToggleIncludeAmount={setIncludeAmountInQr}
                />
              ) : (
                /* Prompt to choose UPI App */
                <div className="space-y-3 rounded-2xl border border-white/15 bg-[#121216] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Open UPI App</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAppPrompt(false);
                        setHandoffNotice('');
                      }}
                      className="text-xs text-zinc-400 hover:text-white"
                    >
                      Show QR
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {SUPPORTED_UPI_APPS.map((app) => {
                      const appHref = buildUpiAppHandoffUri(
                        app.id,
                        dynamicUri || selectedUri || staticUri
                      );
                      return (
                        <button
                          key={app.id}
                          type="button"
                          disabled={!appHref}
                          onClick={() => handleChooseUpiApp(app.id)}
                          className="flex items-center justify-between rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm font-medium text-white hover:border-white disabled:opacity-40"
                        >
                          <span>{app.label}</span>
                          <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                        </button>
                      );
                    })}
                  </div>
                  {handoffNotice && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{handoffNotice}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleConfirmAfterUpi}
                    className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-[#4ADE80] py-3 text-sm font-bold text-black hover:opacity-90"
                  >
                    <Check className="h-4 w-4" />
                    <span>
                      {sourceExpenseId
                        ? `Request Verification (${formatRupees(settlePaise)})`
                        : `Mark ${formatRupees(settlePaise)} Settled`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Primary Settle CTA */}
          {(method === 'cash' || (upiStepComplete && !showAppPrompt)) && (
            <div className="space-y-2">
              {sourceExpenseId && (
                <p className="text-center text-xs text-zinc-400">
                  Sends a settlement verification request to {firstName} before marking this share settled.
                </p>
              )}
              <button
                type="button"
                disabled={!isValidAmount || (method === 'cash' && !cashConfirmed)}
                onClick={handlePrimarySettleClick}
                className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black transition-opacity disabled:opacity-35"
              >
                <span>
                  {method === 'upi' && youOweFriend
                    ? `Settle ${formatRupees(settlePaise)}`
                    : sourceExpenseId
                      ? `Request Verification · ${formatRupees(settlePaise)}`
                      : `Confirm ${formatRupees(settlePaise)}`}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
