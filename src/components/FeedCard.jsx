import React, { useState } from 'react';
import {
  Utensils,
  Coffee,
  Car,
  ShoppingBag,
  Zap,
  Home,
  Handshake,
  Plane,
  Film,
  HeartPulse,
  Sparkles,
  Cookie,
  CheckCircle2,
  XCircle,
  Pencil,
  Trash2,
  Clock,
  Check,
} from 'lucide-react';
import { analyzeExpenseForYou, formatRupees, formatDateShort } from '../engine/ledger.js';
import {
  ENTRY_VERIFICATION,
  getFirstName,
  isExpenseFullySettled,
  getEntryVerificationStatus,
  canVerifyEntry,
  canCancelPendingEntry,
  getEntryMutationPermissions,
  hasMemberVerifiedShare,
} from '../engine/immutableLedger.js';
import {
  canApproveSettlementRequest,
  canCancelSettlementRequest,
} from '../engine/twoStepSettlement.js';

function CategoryGlyph({ category, isSettlement }) {
  const iconClass = 'h-4 w-4 text-zinc-200';
  if (isSettlement || category === 'SETTLED') return <Handshake className={iconClass} strokeWidth={1.8} />;
  switch (category) {
    case 'FOOD':
    case 'CHAI':
      return <Coffee className={iconClass} strokeWidth={1.8} />;
    case 'SNACKS':
      return <Cookie className={iconClass} strokeWidth={1.8} />;
    case 'CAB':
      return <Car className={iconClass} strokeWidth={1.8} />;
    case 'GROCERY':
    case 'SHOPPING':
      return <ShoppingBag className={iconClass} strokeWidth={1.8} />;
    case 'TRAVEL':
      return <Plane className={iconClass} strokeWidth={1.8} />;
    case 'MOVIES':
      return <Film className={iconClass} strokeWidth={1.8} />;
    case 'TECH':
    case 'BILLS':
      return <Zap className={iconClass} strokeWidth={1.8} />;
    case 'RENT':
      return <Home className={iconClass} strokeWidth={1.8} />;
    case 'HEALTH':
      return <HeartPulse className={iconClass} strokeWidth={1.8} />;
    default:
      return <Sparkles className={iconClass} strokeWidth={1.8} />;
  }
}

/**
 * Thinner 60-30-10 Expense Capsule:
 * - Collapsed: ONLY heading + colored red/green amount (+ sleek Settled / Pending indicator)
 * - Expanded on tap: Paid by, Note, Member shares with per-member Settle + strikethrough when settled
 */
export function FeedCard({
  expense,
  friendsMap,
  pendingRequests = [],
  onEdit,
  onDelete,
  onVerifyEntry,
  onSettleMemberSplit,
  onRespondSettlementRequest,
  onSelectFriend,
  isPulsing = false,
  focusFriendId = null,
  isGreyedOut = false,
  showDateBadge = false,
}) {
  const [expanded, setExpanded] = useState(false);

  const analysis = analyzeExpenseForYou(expense);
  const isSettlement = expense.type === 'settlement';
  const isSolo = analysis.kind === 'solo';
  const verificationStatus = getEntryVerificationStatus(expense);
  const isPending = verificationStatus === ENTRY_VERIFICATION.PENDING;
  const isRejectedOrVoided =
    verificationStatus === ENTRY_VERIFICATION.REJECTED ||
    verificationStatus === ENTRY_VERIFICATION.VOIDED;
  const allMembersSettled = isExpenseFullySettled(expense);

  const needsMyVerification = canVerifyEntry(expense, 'you');
  const iInitiatedPending = canCancelPendingEntry(expense, 'you');
  const mutationPerms = getEntryMutationPermissions(expense);

  const payer =
    expense.paidBy === 'you'
      ? { id: 'you', name: 'You' }
      : friendsMap[expense.paidBy] || { id: expense.paidBy, name: 'Friend' };

  const recipient =
    isSettlement && expense.recipientId
      ? expense.recipientId === 'you'
        ? { id: 'you', name: 'You' }
        : friendsMap[expense.recipientId] || { id: expense.recipientId, name: 'Friend' }
      : null;

  // Main collapsed UI displays rounded integers; expanded view reveals exact decimals.
  let amountText = formatRupees(expense.totalPaise, { rounded: true });
  let amountColor = 'text-white';

  if (focusFriendId) {
    const friendSplit = (expense.splits || []).find((s) => s.memberId === focusFriendId);
    const yourSplit = (expense.splits || []).find((s) => s.memberId === 'you');
    let friendSharePaise = friendSplit?.amountPaise ?? 0;
    let friendSignedImpact = 0;

    if (isSettlement) {
      friendSharePaise = expense.totalPaise;
      amountText = formatRupees(friendSharePaise, { rounded: true });
      amountColor = 'text-zinc-400';
    } else if (expense.paidBy === 'you') {
      friendSignedImpact = friendSharePaise;
      amountText = formatRupees(friendSignedImpact, { signed: friendSignedImpact > 0, rounded: true });
      amountColor =
        isRejectedOrVoided || isGreyedOut || friendSplit?.isSettled
          ? 'text-zinc-400'
          : friendSignedImpact > 0
            ? 'text-[#4ADE80]'
            : 'text-zinc-400';
    } else if (expense.paidBy === focusFriendId) {
      const youOweShare = yourSplit?.amountPaise ?? 0;
      friendSignedImpact = -youOweShare;
      amountText = formatRupees(friendSignedImpact, { signed: youOweShare > 0, rounded: true });
      amountColor =
        isRejectedOrVoided || isGreyedOut || yourSplit?.isSettled
          ? 'text-zinc-400'
          : youOweShare > 0
            ? 'text-[#F87171]'
            : 'text-zinc-400';
    } else {
      amountText = formatRupees(friendSharePaise, { rounded: true });
      amountColor = 'text-zinc-400';
    }

    if (isRejectedOrVoided) {
      amountColor = 'text-zinc-500 line-through';
    }
  } else if (isRejectedOrVoided) {
    amountColor = 'text-zinc-500 line-through';
  } else if (isSettlement || allMembersSettled) {
    amountColor = 'text-zinc-400';
  } else if (!isSolo) {
    if (analysis.netImpactPaise > 0) {
      amountText = formatRupees(analysis.netImpactPaise, { signed: true, rounded: true });
      amountColor = 'text-[#4ADE80]';
    } else if (analysis.netImpactPaise < 0) {
      amountText = formatRupees(analysis.netImpactPaise, { signed: true, rounded: true });
      amountColor = 'text-[#F87171]';
    } else {
      amountColor = 'text-zinc-400';
    }
  }

  // Distinct visual styling for Pending vs Settled vs Active
  const capsuleBorderClass = isPending
    ? 'border-dashed border-amber-400/50 bg-[#151412]'
    : isSettlement || allMembersSettled
      ? 'border-white/[0.06] bg-[#0D0D11]'
      : 'border-white/[0.09] bg-[#121216]';

  return (
    <article
      className={`rounded-2xl border px-3.5 py-2.5 transition-colors hover:border-white/20 ${capsuleBorderClass} ${
        isPulsing ? 'animate-live-pulse' : ''
      } ${isRejectedOrVoided ? 'opacity-50' : isGreyedOut ? 'opacity-45 grayscale' : ''}`}
    >
      {/* Collapsed Thinner Capsule: ONLY Heading + Status badge + Amount */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setExpanded((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((prev) => !prev);
          }
        }}
        className="flex cursor-pointer items-center justify-between gap-3 focus:outline-none"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#1A1A20]">
            <CategoryGlyph category={expense.category} isSettlement={isSettlement} />
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h3
              className={`truncate text-[15.5px] font-semibold tracking-tight ${
                isSettlement || allMembersSettled ? 'text-zinc-300' : 'text-white'
              }`}
            >
              {expense.title}
            </h3>

            {isPending && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <Clock className="h-2.5 w-2.5" />
                Pending
              </span>
            )}

            {!isPending && (isSettlement || allMembersSettled) && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#4ADE80]">
                <Check className="h-2.5 w-2.5" />
                Settled
              </span>
            )}

            {showDateBadge && expense.date && (
              <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300">
                {formatDateShort(expense.date)}
              </span>
            )}
          </div>
        </div>

        <span
          className={`shrink-0 font-mono-num text-[16px] font-bold tracking-tight ${amountColor}`}
        >
          {amountText}
        </span>
      </div>

      {/* Inline Mutual Verification Bar for Pending Shared Entries */}
      {isPending && (needsMyVerification || iInitiatedPending) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-2.5">
          {needsMyVerification ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onVerifyEntry?.(expense.id, 'verify');
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black hover:opacity-90"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Verify</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onVerifyEntry?.(expense.id, 'reject');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 px-4 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Decline</span>
              </button>
            </>
          ) : (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs text-amber-300/90">Awaiting friend verification</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onVerifyEntry?.(expense.id, 'cancel');
                }}
                className="rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {/* Details Revealed ONLY On Tap */}
      {expanded && (
        <div className="mt-2.5 space-y-2.5 border-t border-white/[0.07] pt-2.5">
          {/* Who Paid + Total + Time */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>
              {isSettlement
                ? `${getFirstName(payer.name, 'You')} → ${getFirstName(recipient?.name, 'Friend')}`
                : isSolo
                  ? `Solo · ${expense.time || 'Logged'}`
                  : `Paid by ${payer.id === 'you' ? 'You' : getFirstName(payer.name)} · ${formatRupees(expense.totalPaise)}`}
            </span>
            <span className="font-mono-num text-[11px] text-zinc-500">
              {expense.time || expense.date}
            </span>
          </div>

          {expense.note && (
            <p className="rounded-xl bg-black/40 px-3 py-1.5 text-xs text-zinc-300">
              {expense.note}
            </p>
          )}

          {/* Split Members Breakdown with Per-Member Settlement + Strikethrough */}
          {!isSettlement && !isSolo && (
            <div className="space-y-1.5 font-mono-num text-xs">
              {(expense.splits || []).map((split) => {
                const isMe = split.memberId === 'you';
                const member = isMe
                  ? { name: 'You', id: 'you', isShadow: false }
                  : friendsMap[split.memberId] || { name: 'Friend', id: split.memberId };
                const isMemberPayer = split.memberId === expense.paidBy;
                const memberSettled = Boolean(split.isSettled);
                const hasVerifiedShare = hasMemberVerifiedShare(
                  expense,
                  split.memberId,
                  Boolean(member?.isShadow)
                );
                const awaitingIds = Array.isArray(expense.awaitingPartyIds)
                  ? expense.awaitingPartyIds
                  : [];
                const isAwaitingMember =
                  !hasVerifiedShare &&
                  !isRejectedOrVoided &&
                  (awaitingIds.includes(split.memberId) || isPending);
                const pendingSplitReq = (pendingRequests || []).find(
                  (r) =>
                    r.sourceExpenseId === expense.id &&
                    r.status === 'PENDING_COUNTERPARTY' &&
                    (r.splitMemberId === split.memberId ||
                      (!r.splitMemberId &&
                        (r.payerActor === split.memberId ||
                          r.recipientActor === split.memberId)))
                );
                const youApproveSplitReq =
                  pendingSplitReq && canApproveSettlementRequest(pendingSplitReq, 'you');
                const youCanCancelSplitReq =
                  pendingSplitReq && canCancelSettlementRequest(pendingSplitReq, 'you');
                const canSettleThisMember =
                  !isPending &&
                  !isRejectedOrVoided &&
                  !isMemberPayer &&
                  !memberSettled &&
                  !pendingSplitReq &&
                  (split.amountPaise || 0) > 0 &&
                  (expense.paidBy === 'you' || isMe) &&
                  Boolean(onSettleMemberSplit);

                return (
                  <div
                    key={split.memberId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-2.5 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {hasVerifiedShare ? (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]"
                          strokeWidth={2.75}
                          aria-label="Verified share"
                          title="Verified share"
                        />
                      ) : isAwaitingMember ? (
                        <Clock
                          className="h-3 w-3 shrink-0 text-amber-300/80"
                          aria-label="Awaiting verification"
                          title="Awaiting verification"
                        />
                      ) : null}

                      {!isMe ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFriend(split.memberId);
                          }}
                          className={`truncate hover:underline ${
                            memberSettled ? 'line-through text-zinc-500' : 'text-zinc-200 hover:text-white'
                          }`}
                        >
                          {getFirstName(member.name)}
                        </button>
                      ) : (
                        <span
                          className={
                            memberSettled ? 'line-through text-zinc-500' : 'text-zinc-200'
                          }
                        >
                          You
                        </span>
                      )}

                      {isMemberPayer && (
                        <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9.5px] text-zinc-300">
                          Payer
                        </span>
                      )}
                      {memberSettled && (
                        <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#4ADE80]">
                          Settled
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-semibold ${
                          memberSettled
                            ? 'line-through text-zinc-500'
                            : isMemberPayer
                              ? 'text-zinc-300'
                              : expense.paidBy === 'you'
                                ? 'text-[#4ADE80]'
                                : isMe
                                  ? 'text-[#F87171]'
                                  : 'text-zinc-300'
                        }`}
                      >
                        {formatRupees(split.amountPaise)}
                      </span>

                      {pendingSplitReq && (
                        youApproveSplitReq && onRespondSettlementRequest ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRespondSettlementRequest(pendingSplitReq.id, 'approve');
                              }}
                              className="rounded-full bg-[#4ADE80] px-2.5 py-0.5 font-display text-[10.5px] font-bold text-black hover:opacity-90"
                            >
                              Verify Settle
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRespondSettlementRequest(pendingSplitReq.id, 'reject');
                              }}
                              className="rounded-full border border-white/15 px-2 py-0.5 font-display text-[10.5px] font-medium text-zinc-300 hover:bg-white/10"
                            >
                              Decline
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 font-display text-[10px] font-semibold text-amber-300">
                              Pending verify
                            </span>
                            {youCanCancelSplitReq && onRespondSettlementRequest && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRespondSettlementRequest(pendingSplitReq.id, 'cancel');
                                }}
                                className="rounded-full border border-white/15 px-2 py-0.5 font-display text-[10px] text-zinc-300 hover:text-white"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        )
                      )}

                      {canSettleThisMember && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSettleMemberSplit(expense, split);
                          }}
                          className="rounded-full bg-white px-2.5 py-0.5 font-display text-[10.5px] font-bold text-black hover:opacity-90"
                        >
                          Settle
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Actions (Edit solo only, Delete solo + payer/owner mistaken splits) */}
          {(mutationPerms.canEdit || mutationPerms.canDelete) && (
            <div className="flex items-center justify-end gap-2 pt-0.5">
              {mutationPerms.canEdit && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(expense);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-white/10"
                  aria-label={`Edit ${expense.title}`}
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit</span>
                </button>
              )}
              {mutationPerms.canDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(expense.id);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-red-500/30 px-3 py-1 text-xs font-medium text-[#F87171] hover:bg-red-500/10"
                  aria-label={`Delete ${expense.title}`}
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
