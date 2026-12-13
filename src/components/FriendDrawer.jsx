import React, { useState, useEffect } from 'react';
import {
  X,
  Handshake,
  BellRing,
  Send,
  Smartphone,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FeedCard } from './FeedCard.jsx';
import { formatRupees } from '../engine/ledger.js';
import { countsTowardBalance, getFirstName } from '../engine/immutableLedger.js';
import {
  canApproveSettlementRequest,
  canCancelSettlementRequest,
} from '../engine/twoStepSettlement.js';

/**
 * Monochrome Friend Ledger Drawer for Outlays:
 * - Crisp larger net figure & minimal status
 * - Pending 2-step settlement approval requests
 * - Shared immutable history
 */
export function FriendDrawer({
  friend,
  stats,
  sharedExpenses,
  pendingRequests = [],
  friendsMap,
  onClose,
  onSettleUp,
  onRespondSettlementRequest,
  onVerifyEntry,
  onSettleMemberSplit,
  onRemoveFriend,
  onNotifyFriend,
  reminderQuota = { used: 0, remaining: 15, limit: 15 },
  isCloudActive = false,
  onEditExpense,
  onDeleteExpense,
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifyMessage, setNotifyMessage] = useState('');
  const [sendingNotify, setSendingNotify] = useState(false);
  const [notifyError, setNotifyError] = useState('');

  useEffect(() => {
    setConfirmRemove(false);
    setNotifyOpen(false);
    setNotifyMessage('');
    setNotifyError('');
    setSendingNotify(false);
  }, [friend?.id]);

  if (!friend) return null;

  const net = stats?.netPaise ?? 0;
  const grossReceivable = stats?.grossReceivablePaise ?? 0;
  const grossPayable = stats?.grossPayablePaise ?? 0;
  const netSettled =
    (stats?.settledFromFriendPaise ?? 0) - (stats?.settledToFriendPaise ?? 0);

  const friendPendingRequests = (pendingRequests || []).filter(
    (r) => r.friendId === friend.id && r.status === 'PENDING_COUNTERPARTY'
  );

  const remainingReminders = Math.max(0, Number(reminderQuota?.remaining ?? 15));
  const reminderLimit = Number(reminderQuota?.limit || 15);
  const handleSendReminder = async (e) => {
    e.preventDefault();
    if (!onNotifyFriend || sendingNotify || remainingReminders <= 0) return;
    setSendingNotify(true);
    setNotifyError('');
    try {
      await onNotifyFriend(friend, notifyMessage.trim());
      setNotifyMessage('');
      setNotifyOpen(false);
    } catch (err) {
      setNotifyError(err?.message || 'Could not send notification.');
    } finally {
      setSendingNotify(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] border border-white/10 bg-[#0A0A0D] shadow-2xl sm:rounded-[26px]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="shrink-0 rounded-full border border-white/25 p-[2px]">
              <FunkyLogo
                avatarId={friend.avatarId}
                avatarUrl={friend.avatarUrl}
                accentColor="#E4E4E7"
                size={46}
              />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold text-white">
                {friend.name}
              </h2>
              <p className="truncate font-mono-num text-xs text-zinc-400">
                {friend.handle || 'Outlays friend'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {onRemoveFriend && (
              <button
                type="button"
                onClick={() => setConfirmRemove((prev) => !prev)}
                className="rounded-xl border border-white/10 bg-[#141418] p-2 text-zinc-400 hover:text-white"
                aria-label="Remove friend"
                title={`Remove ${friend.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-[#141418] p-2 text-zinc-400 hover:text-white"
              aria-label="Close friend ledger"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Remove Guard / Confirmation (must settle remaining balance first) */}
        {confirmRemove && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-5 py-3">
            <p className="text-xs text-zinc-200">
              {net !== 0
                ? `Settle ${formatRupees(Math.abs(net))} remaining before unfriending.`
                : `Remove ${friend.name}?`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-zinc-300 hover:text-white"
              >
                Cancel
              </button>
              {net !== 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmRemove(false);
                    onSettleUp(friend, net);
                  }}
                  className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black hover:opacity-90"
                >
                  Settle first
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRemoveFriend?.(friend)}
                  className="rounded-full bg-white px-3 py-1 text-xs font-bold text-black hover:opacity-90"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        )}

        {/* Balance Hero & Pending Approvals */}
        <div className="space-y-3 border-b border-white/[0.08] p-5">
          <div className="ambient-card-neutral rounded-[22px] p-4">
            <p className="text-sm font-medium text-zinc-400">
              {net > 0
                ? `${friend.name} owes you`
                : net < 0
                  ? `You owe ${friend.name}`
                  : 'Settled'}
            </p>
            <p
              className={`mt-1 font-mono-num text-3xl font-bold tracking-tight ${
                net > 0 ? 'text-[#4ADE80]' : net < 0 ? 'text-[#F87171]' : 'text-white'
              }`}
            >
              {net === 0 ? '₹0' : formatRupees(net, { signed: true, rounded: true })}
            </p>

            {(grossReceivable > 0 || grossPayable > 0 || netSettled !== 0) && (
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-white/[0.08] pt-3 font-mono-num text-xs text-zinc-400">
                <span>
                  Owed: <strong className="text-zinc-200">{formatRupees(grossReceivable, { rounded: true })}</strong>
                </span>
                <span>
                  You owe: <strong className="text-zinc-200">{formatRupees(grossPayable, { rounded: true })}</strong>
                </span>
                {netSettled !== 0 && (
                  <span>
                    Settled: <strong className="text-zinc-200">{formatRupees(Math.abs(netSettled), { rounded: true })}</strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {friendPendingRequests.map((req) => {
            const youApprove = canApproveSettlementRequest(req, 'you');
            const youInitiated = canCancelSettlementRequest(req, 'you');
            const methodLabel = req.method === 'upi' ? 'UPI' : 'Cash';
            const payerLabel = req.payerActor === 'you' ? 'You' : friend.name;
            const receiverLabel = req.recipientActor === 'you' ? 'You' : friend.name;

            const remainingReminders = Math.max(0, Number(reminderQuota?.remaining ?? 15));
  const reminderLimit = Number(reminderQuota?.limit || 15);
  const handleSendReminder = async (e) => {
    e.preventDefault();
    if (!onNotifyFriend || sendingNotify || remainingReminders <= 0) return;
    setSendingNotify(true);
    setNotifyError('');
    try {
      await onNotifyFriend(friend, notifyMessage.trim());
      setNotifyMessage('');
      setNotifyOpen(false);
    } catch (err) {
      setNotifyError(err?.message || 'Could not send notification.');
    } finally {
      setSendingNotify(false);
    }
  };

  return (
              <div
                key={req.id}
                className="space-y-2.5 rounded-2xl border border-white/20 bg-white/[0.05] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Clock className="h-3.5 w-3.5" />
                    <span>
                      {youApprove
                        ? 'Approve settlement'
                        : `Waiting for ${friend.name}`}
                    </span>
                  </span>
                  <span className="font-mono-num text-sm font-bold text-white">
                    {formatRupees(req.amountPaise)}
                  </span>
                </div>

                <p className="text-xs text-zinc-400">
                  {payerLabel} → {receiverLabel} · {methodLabel}
                  {req.utr ? ` · ${req.utr}` : ''}
                </p>

                <div className="flex flex-wrap gap-2">
                  {youApprove && (
                    <>
                      <button
                        type="button"
                        onClick={() => onRespondSettlementRequest?.(req.id, 'approve')}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black hover:opacity-90"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Settle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondSettlementRequest?.(req.id, 'reject')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}

                  {youInitiated && (
                    <button
                      type="button"
                      onClick={() => onRespondSettlementRequest?.(req.id, 'cancel')}
                      className="inline-flex items-center justify-center rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      Cancel Request
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Primary Actions */}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={net === 0}
              onClick={() => onSettleUp(friend, net)}
              className={`brutal-btn flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-bold transition-all ${
                net !== 0
                  ? 'bg-white text-black hover:opacity-90'
                  : 'cursor-not-allowed border border-white/10 bg-[#121216] text-zinc-500'
              }`}
            >
              {net > 0 ? (
                <>
                  <Handshake className="h-4 w-4" />
                  <span>Settle ({formatRupees(net, { rounded: true })})</span>
                </>
              ) : net < 0 ? (
                <>
                  <Smartphone className="h-4 w-4" />
                  <span>Pay ({formatRupees(Math.abs(net), { rounded: true })})</span>
                </>
              ) : (
                <span>Settled</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setNotifyError('');
                setNotifyOpen((prev) => !prev);
              }}
              className={`brutal-btn inline-flex items-center gap-1.5 rounded-full border px-4 py-3 text-sm font-semibold transition-colors ${
                notifyOpen
                  ? 'border-white bg-white text-black'
                  : 'border-white/15 bg-[#141418] text-white hover:bg-white/10'
              }`}
            >
              <BellRing className="h-4 w-4" />
              <span>Notify</span>
            </button>
          </div>

          {notifyOpen && (
            <form
              onSubmit={handleSendReminder}
              className="space-y-2.5 rounded-2xl border border-white/15 bg-[#121216] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Notify {getFirstName(friend.name)} to settle
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono-num text-[10.5px] font-semibold ${
                    remainingReminders > 0
                      ? 'bg-white/10 text-zinc-200'
                      : 'bg-red-500/15 text-[#F87171]'
                  }`}
                >
                  {remainingReminders}/{reminderLimit} left this month
                </span>
              </div>

              {isCloudActive && friend.isShadow ? (
                <p className="text-xs text-amber-300/90">
                  This friend hasn&apos;t joined Outlays yet, so push/in-app reminders aren&apos;t available.
                </p>
              ) : (
                <>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={notifyMessage}
                    onChange={(e) => setNotifyMessage(e.target.value)}
                    placeholder={
                      net > 0
                        ? `Optional note (default: reminder for ${formatRupees(net, { rounded: true })})`
                        : 'Optional custom message for payment settlement...'
                    }
                    className="w-full resize-none rounded-xl border border-white/10 bg-black px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
                  />

                  {notifyError && (
                    <p className="text-xs text-[#F87171]">{notifyError}</p>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifyOpen(false);
                        setNotifyError('');
                      }}
                      className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={sendingNotify || remainingReminders <= 0}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black hover:opacity-90 disabled:opacity-40"
                    >
                      <Send className="h-3 w-3" />
                      <span>{sendingNotify ? 'Sending...' : 'Send Notification'}</span>
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
        </div>

        {/* Shared History */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-5">
          <span className="block text-xs font-medium text-zinc-400">
            History ({sharedExpenses.length})
          </span>

          {sharedExpenses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
              <p className="text-sm text-zinc-400">No shared entries yet.</p>
            </div>
          ) : (
            sharedExpenses.map((exp) => {
              const splits = exp.splits || [];
              const friendSplit = splits.find((s) => s.memberId === friend.id);
              const yourSplit = splits.find((s) => s.memberId === 'you');
              const isActiveBilateralSplit =
                net !== 0 &&
                exp.type === 'split' &&
                countsTowardBalance(exp) &&
                ((exp.paidBy === 'you' &&
                  friendSplit &&
                  !friendSplit.isSettled &&
                  (friendSplit.amountPaise || 0) > 0) ||
                  (exp.paidBy === friend.id &&
                    yourSplit &&
                    !yourSplit.isSettled &&
                    (yourSplit.amountPaise || 0) > 0));

              const remainingReminders = Math.max(0, Number(reminderQuota?.remaining ?? 15));
  const reminderLimit = Number(reminderQuota?.limit || 15);
  const handleSendReminder = async (e) => {
    e.preventDefault();
    if (!onNotifyFriend || sendingNotify || remainingReminders <= 0) return;
    setSendingNotify(true);
    setNotifyError('');
    try {
      await onNotifyFriend(friend, notifyMessage.trim());
      setNotifyMessage('');
      setNotifyOpen(false);
    } catch (err) {
      setNotifyError(err?.message || 'Could not send notification.');
    } finally {
      setSendingNotify(false);
    }
  };

  return (
                <div key={exp.id}>
                  <p className="mb-1 px-1 font-mono-num text-[11px] text-zinc-500">
                    {exp.date}
                  </p>
                  <FeedCard
                    expense={exp}
                    friendsMap={friendsMap}
                    focusFriendId={friend.id}
                    isGreyedOut={!isActiveBilateralSplit}
                    pendingRequests={pendingRequests}
                    onRespondSettlementRequest={onRespondSettlementRequest}
                    onEdit={onEditExpense}
                    onDelete={onDeleteExpense}
                    onVerifyEntry={onVerifyEntry}
                    onSettleMemberSplit={onSettleMemberSplit}
                    onSelectFriend={() => {}}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
