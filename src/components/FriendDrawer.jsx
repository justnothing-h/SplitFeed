import React, { useState, useEffect } from 'react';
import {
  X,
  Handshake,
  Plus,
  Smartphone,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FeedCard } from './FeedCard.jsx';
import { formatRupees } from '../engine/ledger.js';
import {
  canApproveSettlementRequest,
  canCancelSettlementRequest,
} from '../engine/twoStepSettlement.js';

/**
 * Minimal Ambient 1-on-1 Friend Ledger Drawer:
 * - Clear plain-English Net Balance hero
 * - Pending 2-Step Settlement Verification cards (Approve Step 2 / Decline / Cancel)
 * - Initiate 2-Step Settlement CTA, Split button, and 2-step Remove Friend confirmation
 */
export function FriendDrawer({
  friend,
  stats,
  sharedExpenses,
  pendingRequests = [],
  isCloudActive = false,
  friendsMap,
  onClose,
  onSettleUp,
  onRespondSettlementRequest,
  onRemoveFriend,
  onLogWithFriend,
  onEditExpense,
  onDeleteExpense,
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    setConfirmRemove(false);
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

  const heroCardClass =
    net > 0
      ? 'ambient-card-lime'
      : net < 0
        ? 'ambient-card-red'
        : 'ambient-card-neutral';

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] border border-white/10 bg-[#0F1013] shadow-2xl sm:rounded-[24px]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`shrink-0 rounded-full p-[2px] ${
                net > 0
                  ? 'border-2 border-[#A3E635]/80'
                  : net < 0
                    ? 'border-2 border-[#EF4444]/85'
                    : 'border border-dashed border-zinc-700'
              }`}
            >
              <FunkyLogo
                avatarId={friend.avatarId}
                avatarUrl={friend.avatarUrl}
                accentColor={friend.accentColor}
                size={40}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-display text-base font-bold text-white">
                  {friend.name}
                </h2>
                {friend.isShadow && (
                  <span className="rounded-full border border-[#FACC15]/40 bg-[#FACC15]/10 px-2 py-[1px] font-mono-num text-[9px] font-semibold text-[#FACC15]">
                    Unlinked
                  </span>
                )}
              </div>
              <p className="truncate font-mono-num text-[11px] text-zinc-400">
                {friend.handle || 'SplitFeed friend'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onRemoveFriend && (
              <button
                type="button"
                onClick={() => setConfirmRemove((prev) => !prev)}
                className="rounded-xl border border-white/[0.08] bg-[#141518] p-2 text-zinc-400 transition-colors hover:border-[#EF4444]/40 hover:text-[#EF4444]"
                aria-label="Remove friend"
                title={`Remove ${friend.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/[0.08] bg-[#141518] p-2 text-zinc-400 transition-colors hover:text-white"
              aria-label="Close friend ledger"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Remove Confirmation */}
        {confirmRemove && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-2.5">
            <p className="text-xs text-zinc-200">
              {net !== 0
                ? `${friend.name} has an unsettled balance (${formatRupees(Math.abs(net))}). Remove anyway?`
                : `Remove ${friend.name} from your friends list?`}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="rounded-lg border border-white/15 px-2.5 py-1 font-mono-num text-[10px] font-semibold text-zinc-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onRemoveFriend?.(friend)}
                className="rounded-lg bg-[#EF4444] px-2.5 py-1 font-mono-num text-[10px] font-bold text-white hover:opacity-90"
              >
                Remove
              </button>
            </div>
          </div>
        )}

        {/* Balance Summary + Pending 2-Step Approvals */}
        <div className="space-y-3 border-b border-white/[0.06] p-4">
          <div className={`rounded-2xl p-4 ${heroCardClass}`}>
            <div>
              <p className="text-xs font-medium text-zinc-400">
                {net > 0
                  ? `${friend.name} owes you`
                  : net < 0
                    ? `You owe ${friend.name}`
                    : `Settled with ${friend.name}`}
              </p>
              <p
                className={`mt-1 font-mono-num text-2xl font-bold tracking-tight ${
                  net > 0
                    ? 'text-[#A3E635]'
                    : net < 0
                      ? 'text-[#EF4444]'
                      : 'text-zinc-200'
                }`}
              >
                {net === 0 ? '₹0' : formatRupees(net, { signed: true })}
              </p>
            </div>

            {(grossReceivable > 0 || grossPayable > 0 || netSettled !== 0) && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-white/[0.06] pt-2.5 font-mono-num text-[11px] text-zinc-400">
                <span>
                  Owed to you:{' '}
                  <strong className="text-zinc-200">{formatRupees(grossReceivable)}</strong>
                </span>
                <span>
                  You owe:{' '}
                  <strong className="text-zinc-200">{formatRupees(grossPayable)}</strong>
                </span>
                {netSettled !== 0 && (
                  <span>
                    Settled:{' '}
                    <strong className="text-zinc-200">{formatRupees(Math.abs(netSettled))}</strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Pending 2-Step Settlement Approval Requests */}
          {friendPendingRequests.map((req) => {
            const youApprove = canApproveSettlementRequest(req, 'you');
            const youInitiated = canCancelSettlementRequest(req, 'you');
            const methodLabel = req.method === 'upi' ? 'UPI' : 'Cash';
            const payerLabel = req.payerActor === 'you' ? 'You' : friend.name;
            const receiverLabel = req.recipientActor === 'you' ? 'You' : friend.name;

            return (
              <div
                key={req.id}
                className="space-y-2 rounded-2xl border border-[#FACC15]/35 bg-[#FACC15]/10 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase text-[#FACC15]">
                    <Clock className="h-3.5 w-3.5" />
                    <span>
                      {youApprove
                        ? 'STEP 2: YOUR APPROVAL NEEDED'
                        : `STEP 1 DONE • AWAITING ${friend.name.toUpperCase()}`}
                    </span>
                  </span>
                  <span className="font-mono-num text-xs font-bold text-white">
                    {formatRupees(req.amountPaise)}
                  </span>
                </div>

                <p className="text-[11px] text-zinc-300">
                  {payerLabel} → {receiverLabel} ({methodLabel})
                  {req.utr ? ` • UTR ${req.utr}` : ''}. Balance clears only after both approve.
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {youApprove && (
                    <>
                      <button
                        type="button"
                        onClick={() => onRespondSettlementRequest?.(req.id, 'approve')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#A3E635] px-3 py-1.5 font-mono-num text-[11px] font-bold text-[#0A0A0C] hover:opacity-90"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Settle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondSettlementRequest?.(req.id, 'reject')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-1.5 font-mono-num text-[11px] font-bold text-[#EF4444] hover:bg-[#EF4444]/20"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}

                  {youInitiated && (
                    <>
                      {!isCloudActive && (
                        <button
                          type="button"
                          onClick={() =>
                            onRespondSettlementRequest?.(req.id, 'simulate_approve')
                          }
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#A3E635] px-3 py-1.5 font-mono-num text-[10.5px] font-bold text-[#0A0A0C] hover:opacity-90"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Simulate {friend.name} Approval (Demo)</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRespondSettlementRequest?.(req.id, 'cancel')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 font-mono-num text-[10.5px] font-semibold text-zinc-200 hover:bg-white/[0.12]"
                      >
                        <span>Cancel Request</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {/* Primary Actions */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={net === 0}
              onClick={() => onSettleUp(friend, net)}
              className={`brutal-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-all ${
                net > 0
                  ? 'bg-white text-[#0A0A0C] hover:opacity-90'
                  : net < 0
                    ? 'bg-[#A3E635] text-[#0A0A0C] hover:opacity-90'
                    : 'cursor-not-allowed border border-white/[0.08] bg-[#141518] text-zinc-500'
              }`}
            >
              {net > 0 ? (
                <>
                  <Handshake className="h-4 w-4" />
                  <span>2-Step Settle ({formatRupees(net)})</span>
                </>
              ) : net < 0 ? (
                <>
                  <Smartphone className="h-4 w-4" />
                  <span>Pay &amp; Request Settle ({formatRupees(Math.abs(net))})</span>
                </>
              ) : (
                <>
                  <Handshake className="h-4 w-4" />
                  <span>All Settled</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onLogWithFriend(friend.id)}
              className="brutal-btn inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#141518] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/[0.08]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Split</span>
            </button>
          </div>

          {net < 0 && (
            <p className="text-[11px] text-zinc-400">
              Requires 2-step approval: you submit payment (Step 1), and <strong className="font-medium text-zinc-200">{friend.name}</strong> approves receipt (Step 2) before balance settles.
            </p>
          )}
        </div>

        {/* Shared History */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-400">
              Shared History ({sharedExpenses.length})
            </span>
          </div>

          {sharedExpenses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] p-6 text-center">
              <p className="text-xs text-zinc-400">
                No shared expenses with {friend.name} yet.
              </p>
            </div>
          ) : (
            sharedExpenses.map((exp) => (
              <div key={exp.id}>
                <p className="mb-1 px-1 font-mono-num text-[10px] text-zinc-500">
                  {exp.date}
                </p>
                <FeedCard
                  expense={exp}
                  friendsMap={friendsMap}
                  onEdit={onEditExpense}
                  onDelete={onDeleteExpense}
                  onSelectFriend={() => {}}
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
