import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Handshake,
  Smartphone,
  Banknote,
  Copy,
  Check,
  Send,
  Lock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Bug,
  Clock,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { UpiQrCard } from './UpiQrCard.jsx';
import { rupeesToPaise, paiseToInputString, formatRupees } from '../engine/ledger.js';
import {
  canSettleCash,
} from '../engine/analytics.js';
import { canInitiateTwoStepSettlement } from '../engine/twoStepSettlement.js';
import {
  PAYMENT_STATUS,
  SUPPORTED_UPI_APPS,
  isValidUpiId,
  generateTransactionRef,
  resolveUpiQrSelection,
  maskUpiUriForLogs,
  initiateUpiHandoff,
  verifyPaymentStatus,
  startPaymentStatusPolling,
  createUpiDiagnosticEntry,
} from '../engine/upiPayment.js';

const UPI_STORAGE_KEY = 'splitfeed_friend_upi_map_v1';
const PAYMENT_VERIFY_URL = import.meta.env.VITE_PAYMENT_VERIFY_URL || '';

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
 * Phase 4 Security-Hardened Settlement Modal:
 * - Clean UPI URI generation with unique `tr` ref & integer paise validation
 * - Validated QR payload (`UpiQrCard`) with Static VPA vs Exact Amount toggle
 * - App-specific UPI handoff (PhonePe, GPay, Paytm, BHIM, Generic) with unavailable-app fallback
 * - Explicit payment status machine: PENDING | SUCCESS (server-verified only) | FAILED | DEMO_PAYMENT
 * - Never trusts client clicks/QR scans/screenshots as real SUCCESS, and never stores PINs/OTPs
 */
export function SettleUpModal({
  isOpen,
  friend,
  user,
  netPaise,
  isCloudActive = false,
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
  const [txRef, setTxRef] = useState('');
  const [selectedApp, setSelectedApp] = useState('phonepe');
  const [includeAmountInQr, setIncludeAmountInQr] = useState(true);

  const [paymentStatus, setPaymentStatus] = useState(PAYMENT_STATUS.PENDING);
  const [providerVerified, setProviderVerified] = useState(false);
  const [utrRef, setUtrRef] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [upiSavedFlash, setUpiSavedFlash] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagnosticLogs, setDiagnosticLogs] = useState([]);
  const [autoPollingActive, setAutoPollingActive] = useState(false);
  const autoSettledRef = useRef(false);

  const appendLog = useCallback((entry) => {
    setDiagnosticLogs((prev) => [entry, ...prev].slice(0, 12));
  }, []);

  useEffect(() => {
    if (!isOpen || !friend) return;
    const freshRef = generateTransactionRef('SF');
    autoSettledRef.current = false;
    setAmountInput(paiseToInputString(absNetPaise));
    setMethod('upi');
    const initialVpa = youOweFriend
      ? friend.upiId || loadSavedUpi(friend.id)
      : user?.upiId || loadSavedUpi('__you__');
    setUpiId(initialVpa || '');
    setTxRef(freshRef);
    setIncludeAmountInQr(true);
    setPaymentStatus(PAYMENT_STATUS.PENDING);
    setProviderVerified(false);
    setUtrRef('');
    setStatusReason('');
    setVerifying(false);
    setCashConfirmed(false);
    setCopiedVpa(false);
    setUpiSavedFlash(false);
    setDiagnosticLogs([]);
  }, [isOpen, friend, user?.upiId, absNetPaise, youOweFriend]);

  // Regenerate verification state whenever amount, VPA, or method changes
  useEffect(() => {
    if (!isOpen) return;
    setPaymentStatus(PAYMENT_STATUS.PENDING);
    setProviderVerified(false);
    setUtrRef('');
    setStatusReason('');
    setCashConfirmed(false);
    setTxRef(generateTransactionRef('SF'));
  }, [amountInput, upiId, method, isOpen]);

  const settlePaise = rupeesToPaise(amountInput);
  const isPartial = settlePaise > 0 && settlePaise < absNetPaise;
  const isValidAmount = settlePaise > 0 && settlePaise <= absNetPaise;
  const hasValidUpi = isValidUpiId(upiId);

  const { dynamicUri, staticUri, selectedUri } = hasValidUpi
    ? resolveUpiQrSelection({
        upiId: upiId.trim(),
        payeeName: youOweFriend ? friend?.name : user?.name || 'SplitFeed',
        amountPaise: isValidAmount ? settlePaise : 0,
        note: `SplitFeed settle ${friend?.name || 'Friend'}`,
        txRef,
        includeAmountInQr,
      })
    : { dynamicUri: '', staticUri: '', selectedUri: '' };

  const step1Check = canInitiateTwoStepSettlement({
    friend,
    netPaise,
    settlePaise,
    method,
    isCloudActive,
  });

  const canSubmitStep1 =
    step1Check.allowed &&
    (method === 'cash'
      ? cashAllowed && cashConfirmed
      : hasValidUpi && paymentStatus !== PAYMENT_STATUS.FAILED);

  const handleQrValidated = useCallback(
    ({ valid, reason, uri }) => {
      appendLog(
        createUpiDiagnosticEntry({
          stage: 'QR_VALIDATION',
          status: valid ? PAYMENT_STATUS.PENDING : PAYMENT_STATUS.FAILED,
          txRef,
          upiId,
          uri,
          qrValid: valid,
          message: valid ? 'QR payload matches validated UPI URI.' : 'QR payload check failed.',
          reason,
        })
      );
    },
    [appendLog, txRef, upiId]
  );

  // Automatic server-verified settlement poller while QR / UPI payment is PENDING
  useEffect(() => {
    if (
      !isOpen ||
      !friend ||
      method !== 'upi' ||
      !hasValidUpi ||
      !isValidAmount ||
      !PAYMENT_VERIFY_URL ||
      paymentStatus !== PAYMENT_STATUS.PENDING
    ) {
      setAutoPollingActive(false);
      return () => {};
    }

    const poller = startPaymentStatusPolling({
      txRef,
      expectedPaise: settlePaise,
      upiId,
      verifyUrl: PAYMENT_VERIFY_URL,
      isDemoMode: !isCloudActive,
      intervalMs: 4000,
      maxAttempts: 45,
      onVerifiedSuccess: (res) => {
        if (autoSettledRef.current) return;
        autoSettledRef.current = true;
        setAutoPollingActive(false);
        setPaymentStatus(PAYMENT_STATUS.SUCCESS);
        setProviderVerified(true);
        setUtrRef(res.utr || '');
        setStatusReason('Server webhook confirmed payment receipt — settling automatically.');
        appendLog(
          createUpiDiagnosticEntry({
            stage: 'AUTO_SETTLED',
            status: PAYMENT_STATUS.SUCCESS,
            txRef,
            upiId,
            message: `Auto-settled after verified webhook receipt (UTR ${res.utr || 'N/A'}).`,
          })
        );
        onConfirmSettle({
          friend,
          netPaise,
          settlePaise,
          method: 'upi',
          upiId: upiId.trim(),
          paymentStatus: PAYMENT_STATUS.SUCCESS,
          providerVerified: true,
          allowDemoPayment: !isCloudActive,
          cashConfirmed: false,
          txRef,
          upiRef: res.utr || '',
        });
      },
      onFailed: (res) => {
        setAutoPollingActive(false);
        setPaymentStatus(PAYMENT_STATUS.FAILED);
        setProviderVerified(false);
        setStatusReason(res.reason || 'Payment declined by PSP / bank risk control.');
        appendLog(
          createUpiDiagnosticEntry({
            stage: 'POLL_FAILED',
            status: PAYMENT_STATUS.FAILED,
            txRef,
            upiId,
            message: 'Auto-settlement halted due to FAILED server status.',
            reason: res.reason,
          })
        );
      },
    });

    setAutoPollingActive(poller.active);
    return () => {
      poller.stop();
      setAutoPollingActive(false);
    };
  }, [
    isOpen,
    friend,
    netPaise,
    method,
    hasValidUpi,
    isValidAmount,
    settlePaise,
    txRef,
    upiId,
    paymentStatus,
    isCloudActive,
    appendLog,
    onConfirmSettle,
  ]);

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
    appendLog(
      createUpiDiagnosticEntry({
        stage: 'COPY_VPA',
        status: PAYMENT_STATUS.PENDING,
        txRef,
        upiId: cleanVpa,
        message: 'Copied receiver UPI ID for direct transfer inside UPI app.',
      })
    );
    try {
      await navigator.clipboard.writeText(cleanVpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleLaunchApp = () => {
    if (!selectedUri) return;
    persistUpi(upiId);
    setPaymentStatus(PAYMENT_STATUS.PENDING);
    setProviderVerified(false);
    setStatusReason('Awaiting app completion and server-side verification.');

    const res = initiateUpiHandoff({
      appId: selectedApp,
      standardUri: selectedUri,
      onUnavailable: ({ reason }) => {
        setStatusReason(reason);
        appendLog(
          createUpiDiagnosticEntry({
            stage: 'APP_HANDOFF_FALLBACK',
            status: PAYMENT_STATUS.PENDING,
            txRef,
            upiId,
            uri: selectedUri,
            appId: selectedApp,
            message: 'UPI app did not launch on this device.',
            reason,
          })
        );
      },
    });

    appendLog(
      createUpiDiagnosticEntry({
        stage: 'APP_HANDOFF',
        status: res.status,
        txRef,
        upiId,
        uri: selectedUri,
        appId: selectedApp,
        message: res.launched
          ? `Launched ${selectedApp} handoff; settlement remains PENDING verification.`
          : 'Failed to launch UPI app.',
        reason: res.reason,
      })
    );

    if (!res.launched && res.reason) {
      setStatusReason(res.reason);
    }
  };

  const handleServerVerify = async () => {
    setVerifying(true);
    try {
      const res = await verifyPaymentStatus({
        txRef,
        expectedPaise: settlePaise,
        upiId,
        verifyUrl: PAYMENT_VERIFY_URL,
        isDemoMode: !isCloudActive,
        simulateDemo: false,
      });

      setPaymentStatus(res.status);
      setProviderVerified(Boolean(res.verified));
      setUtrRef(res.utr || '');
      setStatusReason(res.reason || '');

      appendLog(
        createUpiDiagnosticEntry({
          stage: 'SERVER_VERIFY',
          status: res.status,
          txRef,
          upiId,
          message: res.verified
            ? `Provider verified payment (UTR ${res.utr || 'N/A'}).`
            : 'Server verification did not mark SUCCESS.',
          reason: res.reason,
        })
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleReportFailed = () => {
    const securityMsg =
      'Marked FAILED (e.g. PhonePe/Bank post-PIN Security Reason decline). Retry with VPA-Only QR or direct VPA transfer, or escalate txRef to bank/PSP support.';
    setPaymentStatus(PAYMENT_STATUS.FAILED);
    setProviderVerified(false);
    setStatusReason(securityMsg);
    appendLog(
      createUpiDiagnosticEntry({
        stage: 'PAYMENT_FAILED',
        status: PAYMENT_STATUS.FAILED,
        txRef,
        upiId,
        uri: selectedUri,
        appId: selectedApp,
        message: 'User reported transaction failure / security decline.',
        reason: securityMsg,
      })
    );
  };

  const handleDemoPayment = async () => {
    if (isCloudActive) return;
    const res = await verifyPaymentStatus({
      txRef,
      expectedPaise: settlePaise,
      upiId,
      isDemoMode: true,
      simulateDemo: true,
    });
    setPaymentStatus(res.status);
    setProviderVerified(false);
    setUtrRef(res.utr || '');
    setStatusReason(res.reason || '');
    appendLog(
      createUpiDiagnosticEntry({
        stage: 'DEMO_SIMULATION',
        status: res.status,
        txRef,
        upiId,
        message: 'Simulated DEMO_PAYMENT in offline demo mode.',
        reason: res.reason,
      })
    );
  };

  const whatsappUrl = hasValidUpi
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hey ${friend.name}, please pay ${
          isValidAmount ? formatRupees(settlePaise) : 'your pending balance'
        } on SplitFeed to UPI ID: ${upiId.trim()} (Ref: ${txRef})`
      )}`
    : '';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmitStep1) return;
    if (method === 'upi' && hasValidUpi) {
      persistUpi(upiId);
    }
    onConfirmSettle({
      friend,
      netPaise,
      settlePaise,
      method,
      upiId: upiId.trim(),
      paymentStatus: method === 'upi' ? paymentStatus : PAYMENT_STATUS.PENDING,
      providerVerified: method === 'upi' ? providerVerified : false,
      allowDemoPayment: !isCloudActive,
      cashConfirmed: method === 'cash' ? cashConfirmed : false,
      txRef,
      upiRef: utrRef.trim(),
    });
  };

  const statusBadgeClass =
    paymentStatus === PAYMENT_STATUS.SUCCESS
      ? 'border-[#A3E635]/50 bg-[#A3E635]/10 text-[#A3E635]'
      : paymentStatus === PAYMENT_STATUS.DEMO_PAYMENT
        ? 'border-[#FACC15]/50 bg-[#FACC15]/10 text-[#FACC15]'
        : paymentStatus === PAYMENT_STATUS.FAILED
          ? 'border-[#EF4444]/50 bg-[#EF4444]/10 text-[#EF4444]'
          : 'border-white/[0.1] bg-[#0A0A0C] text-zinc-300';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[24px] border border-white/10 bg-[#0F1013] p-4 shadow-2xl sm:rounded-[24px]">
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
          {/* Two-Step Mutual Verification Progress Indicator */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141518] px-3 py-2 font-mono-num text-[10px]">
            <span className="font-bold text-white">1. You Initiate</span>
            <span className="text-zinc-600">→</span>
            <span className="text-zinc-400">2. {friend.name} Approves</span>
          </div>

          {/* Amount Input + Partial/Full Presets */}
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
              <span className="font-mono-num text-2xl font-bold text-zinc-400">₹</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                autoFocus
                className="w-full bg-transparent font-mono-num text-3xl font-bold text-white focus:outline-none"
              />
            </div>

            <p className="mt-1.5 font-mono-num text-[10.5px] text-zinc-400">
              {!isValidAmount ? (
                <span className="text-[#EF4444]">
                  Enter between ₹0.01 and {formatRupees(absNetPaise)}
                </span>
              ) : isPartial ? (
                <span>
                  Partial • Remaining:{' '}
                  <strong className="text-white">
                    {formatRupees(absNetPaise - settlePaise)}
                  </strong>
                </span>
              ) : (
                <span className="text-[#A3E635]">
                  Full settlement • Story ring clears to ₹0
                </span>
              )}
            </p>
          </div>

          {/* Payment Method Toggle */}
          <div className="space-y-1.5">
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
                disabled={!cashAllowed}
                onClick={() => {
                  if (cashAllowed) setMethod('cash');
                }}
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
              <p className="px-1 text-[10.5px] text-zinc-400">
                Cash ownership belongs solely to <strong className="text-zinc-200">{friend.name}</strong> (the person you are paying).
              </p>
            )}
          </div>

          {/* Payee Cash Mode */}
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
                  ? 'CASH PAYMENT RECEIVED'
                  : 'CONFIRM CASH RECEIPT'}
              </span>
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0A0A0C] px-3 py-2.5 text-xs text-zinc-200 hover:border-white/20">
                <input
                  type="checkbox"
                  checked={cashConfirmed}
                  onChange={(e) => setCashConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#A3E635]"
                />
                <span>
                  I received {formatRupees(settlePaise)} cash from {friend.name}
                </span>
              </label>
            </div>
          )}

          {/* Hardened UPI Payment & Verification Section */}
          {method === 'upi' && (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#141518] p-3.5">
              {/* VPA Field */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="font-mono-num text-[10px] uppercase text-zinc-400">
                    {youOweFriend
                      ? `${friend.name.toUpperCase()}'S UPI ID`
                      : 'YOUR UPI ID'}
                  </label>
                  <div className="flex items-center gap-2">
                    {upiSavedFlash && (
                      <span className="font-mono-num text-[9.5px] text-[#A3E635]">Saved</span>
                    )}
                    <span className="font-mono-num text-[9.5px] text-zinc-500">
                      Ref: {txRef.slice(0, 10)}
                    </span>
                  </div>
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
                    Enter a valid UPI ID (e.g. <code className="text-zinc-200">name@okaxis</code>) to build a verified UPI URI &amp; QR payload.
                  </span>
                </div>
              ) : (
                <>
                  {/* Validated QR Code + Dynamic/Static Switch */}
                  <UpiQrCard
                    dynamicUri={dynamicUri}
                    staticUri={staticUri}
                    settlePaise={settlePaise}
                    includeAmountInQr={includeAmountInQr}
                    onToggleIncludeAmount={setIncludeAmountInQr}
                    onQrValidated={handleQrValidated}
                  />

                  {/* App Selector & Explicit User-Initiated Handoff */}
                  <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0A0A0C] p-3">
                    {youOweFriend && (
                      <div className="flex flex-wrap gap-1">
                        {SUPPORTED_UPI_APPS.map((app) => (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => setSelectedApp(app.id)}
                            className={`rounded-full px-2.5 py-1 font-mono-num text-[10px] transition-colors ${
                              selectedApp === app.id
                                ? 'bg-white font-bold text-[#0A0A0C]'
                                : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {app.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {youOweFriend ? (
                        <button
                          type="button"
                          disabled={!selectedUri}
                          onClick={handleLaunchApp}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 font-mono-num text-[11px] font-bold text-[#0A0A0C] hover:opacity-90 disabled:opacity-40"
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          <span>
                            Open {SUPPORTED_UPI_APPS.find((a) => a.id === selectedApp)?.label}
                          </span>
                        </button>
                      ) : (
                        whatsappUrl && (
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => persistUpi(upiId)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 font-mono-num text-[11px] font-bold text-[#0A0A0C] hover:opacity-90"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Request on WhatsApp</span>
                          </a>
                        )
                      )}

                      <button
                        type="button"
                        onClick={handleCopyUpiId}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2 font-mono-num text-[11px] font-bold text-zinc-200 hover:bg-white/[0.1]"
                      >
                        {copiedVpa ? (
                          <Check className="h-3.5 w-3.5 text-[#A3E635]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedVpa ? 'Copied VPA' : 'Copy UPI ID'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Strict 4-State Payment Verification Box */}
                  <div className={`space-y-2 rounded-xl border p-3 ${statusBadgeClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase">
                        {paymentStatus === PAYMENT_STATUS.SUCCESS ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : paymentStatus === PAYMENT_STATUS.FAILED ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : paymentStatus === PAYMENT_STATUS.DEMO_PAYMENT ? (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        <span>STATUS: {paymentStatus}</span>
                      </span>

                      <span className="font-mono-num text-[9.5px] opacity-75">
                        {providerVerified
                          ? 'Server Verified'
                          : autoPollingActive
                            ? 'Listening for Webhook...'
                            : isCloudActive
                              ? 'Awaiting PSP Webhook'
                              : 'Local / Demo'}
                      </span>
                    </div>

                    {!PAYMENT_VERIFY_URL && paymentStatus === PAYMENT_STATUS.PENDING && (
                      <p className="text-[10.5px] leading-relaxed text-zinc-400">
                        {autoPollingActive
                          ? 'Polling PSP verification endpoint automatically...'
                          : 'Automatic QR settlement activates once a PSP webhook endpoint (VITE_PAYMENT_VERIFY_URL) is connected. Personal P2P QRs do not send bank callbacks to browsers.'}
                      </p>
                    )}

                    {statusReason && (
                      <p className="text-[11px] leading-relaxed opacity-90">{statusReason}</p>
                    )}

                    <div className="mt-2">
                      <input
                        type="text"
                        placeholder="UPI Ref / UTR (optional, helps friend verify)"
                        value={utrRef}
                        onChange={(e) => setUtrRef(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.08] bg-[#141518] px-2.5 py-1.5 font-mono-num text-[10.5px] text-white placeholder:text-zinc-600 focus:border-white/30 focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={handleServerVerify}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 font-mono-num text-[10px] font-bold text-white hover:bg-white/[0.12] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${verifying ? 'animate-spin' : ''}`} />
                        <span>{verifying ? 'Verifying...' : 'Verify via Server'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleReportFailed}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-2.5 py-1.5 font-mono-num text-[10px] font-bold text-[#EF4444] hover:bg-[#EF4444]/20"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        <span>Declined</span>
                      </button>

                      {!isCloudActive && (
                        <button
                          type="button"
                          onClick={handleDemoPayment}
                          className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-2.5 py-1.5 font-mono-num text-[10px] font-bold text-[#FACC15] hover:bg-[#FACC15]/20"
                        >
                          <span>Simulate DEMO_PAYMENT (Offline Test Only)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Privacy-Safe Diagnostic Logs */}
                  <div className="rounded-xl border border-white/[0.06] bg-[#0A0A0C]">
                    <button
                      type="button"
                      onClick={() => setShowDiagnostics((prev) => !prev)}
                      className="flex w-full items-center justify-between px-3 py-2 font-mono-num text-[10px] text-zinc-400 hover:text-white"
                    >
                      <span className="flex items-center gap-1.5">
                        <Bug className="h-3 w-3" />
                        <span>UPI Diagnostics ({diagnosticLogs.length})</span>
                      </span>
                      <span>{showDiagnostics ? 'Hide' : 'Show'}</span>
                    </button>

                    {showDiagnostics && (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto border-t border-white/[0.06] p-2.5 font-mono-num text-[9.5px] text-zinc-400">
                        <p className="break-all text-zinc-500">
                          URI: {maskUpiUriForLogs(selectedUri)}
                        </p>
                        {diagnosticLogs.map((log) => (
                          <div key={log.id} className="rounded border border-white/[0.05] p-1.5">
                            <span className="font-bold text-zinc-200">
                              [{log.stage}] {log.status}
                            </span>{' '}
                            {log.appId && <span>• {log.appId}</span>}
                            <p className="text-zinc-400">{log.message}</p>
                            {log.reason && <p className="text-[#EF4444]">{log.reason}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {!step1Check.allowed && step1Check.reason && (
            <p className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-[11px] text-[#EF4444]">
              {step1Check.reason}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmitStep1}
            className={`brutal-btn flex w-full items-center justify-center gap-2 rounded-xl py-3 font-display text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
              canSubmitStep1 ? 'bg-white text-[#0A0A0C]' : 'bg-white text-[#0A0A0C]'
            }`}
          >
            {canSubmitStep1 ? <Handshake className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            <span>
              {paymentStatus === PAYMENT_STATUS.FAILED
                ? 'Blocked • Failed Payment Cannot Submit'
                : !canSubmitStep1
                  ? 'Complete Step 1 Details to Request'
                  : `Submit Step 1 • Await ${friend.name} (${formatRupees(settlePaise)})`}
            </span>
          </button>

          <p className="text-center font-mono-num text-[10px] text-zinc-500">
            Two-step lock: Balance updates only after {friend.name} approves Step 2.
          </p>
        </form>
      </div>
    </div>
  );
}
