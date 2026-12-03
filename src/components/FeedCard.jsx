import React, { useState } from 'react';
import {
  Utensils,
  Coffee,
  Car,
  ShoppingBag,
  Zap,
  Home,
  Handshake,
  Lock,
  CheckCircle2,
  XCircle,
  Pencil,
  Trash2,
  Clock,
} from 'lucide-react';
import { analyzeExpenseForYou, formatRupees } from '../engine/ledger.js';
import {
  ENTRY_VERIFICATION,
  computeEntryIntegrityHash,
  getEntryVerificationStatus,
  canVerifyEntry,
  canCancelPendingEntry,
  getEntryMutationPermissions,
} from '../engine/immutableLedger.js';

function CategoryGlyph({ category, isSettlement }) {
  const iconClass = 'h-5 w-5 text-zinc-200';
  if (isSettlement || category === 'SETTLED') return <Handshake className={iconClass} strokeWidth={1.75} />;
  switch (category) {
    case 'FOOD':
      return <Utensils className={iconClass} strokeWidth={1.75} />;
    case 'CHAI':
      return <Coffee className={iconClass} strokeWidth={1.75} />;
    case 'CAB':
      return <Car className={iconClass} strokeWidth={1.75} />;
    case 'GROCERY':
      return <ShoppingBag className={iconClass} strokeWidth={1.75} />;
    case 'TECH':
      return <Zap className={iconClass} strokeWidth={1.75} />;
    case 'RENT':
      return <Home className={iconClass} strokeWidth={1.75} />;
    default:
      return <ShoppingBag className={iconClass} strokeWidth={1.75} />;
  }
}

/**
 * Monochrome Transaction Row inspired by the attached reference UI:
 * - Matte icon tile on left
 * - Larger crisp title & concise 1-line subtitle
 * - High-contrast figure on right
 * - Mutual verification controls when awaiting approval; locked immutable record once verified
 */
export function FeedCard({
  expense,
  friendsMap,
  onEdit,
  onDelete,
  onVerifyEntry,
  onSelectFriend,
  isPulsing = false,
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

  let bigFigureText = formatRupees(expense.totalPaise);
  let bigFigureColor = 'text-white';
  let statusHint = '';

  if (isRejectedOrVoided) {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-500 line-through';
    statusHint = verificationStatus === ENTRY_VERIFICATION.REJECTED ? 'Declined' : 'Cancelled';
  } else if (isPending) {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-200';
    statusHint = needsMyVerification ? 'Verify' : 'Pending';
  } else if (isSettlement) {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-300';
    statusHint = 'Settled';
  } else if (!isSolo) {
    if (analysis.netImpactPaise > 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true });
      bigFigureColor = 'text-white';
      statusHint = 'Owed';
    } else if (analysis.netImpactPaise < 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true });
      bigFigureColor = 'text-zinc-300';
      statusHint = 'You owe';
    } else {
      bigFigureText = '₹0';
      bigFigureColor = 'text-zinc-500';
      statusHint = 'Settled';
    }
  } else {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-white';
    statusHint = 'Personal';
  }

  let subtitle = '';
  if (isSettlement) {
    subtitle = `${payer.name} → ${recipient?.name || 'Friend'}`;
  } else if (isSolo) {
    subtitle = expense.time || 'Personal';
  } else if (isPending) {
    subtitle = `${payer.name} · ${formatRupees(expense.totalPaise)}`;
  } else if (expense.paidBy === 'you') {
    subtitle = `You paid ${formatRupees(expense.totalPaise)}`;
  } else {
    subtitle = `${payer.name} paid ${formatRupees(expense.totalPaise)}`;
  }

  const integrityDigest = expense.integrityHash || computeEntryIntegrityHash(expense);

  return (
    <article
      className={`brutal-card brutal-card-hover rounded-[22px] px-4 py-3.5 ${
        isPulsing ? 'animate-live-pulse' : ''
      } ${isRejectedOrVoided ? 'opacity-55' : ''}`}
    >
      {/* Primary Reference-Style Row */}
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
        className="flex cursor-pointer items-center justify-between gap-3.5 focus:outline-none"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#16161B]">
            <CategoryGlyph category={expense.category} isSettlement={isSettlement} />
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[16px] font-semibold tracking-tight text-white">
              {expense.title}
            </h3>
            <p className="mt-0.5 truncate text-[13px] text-zinc-400">{subtitle}</p>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <span
            className={`block font-mono-num text-[17px] font-bold tracking-tight ${bigFigureColor}`}
          >
            {bigFigureText}
          </span>
          <span className="mt-0.5 flex items-center justify-end gap-1 font-mono-num text-[11px] text-zinc-400">
            {isPending && <Clock className="h-3 w-3 text-zinc-300" />}
            {!isPending && !isSolo && !isRejectedOrVoided && (
              <Lock className="h-2.5 w-2.5 text-zinc-500" />
            )}
            <span>{statusHint}</span>
          </span>
        </div>
      </div>

      {/* Inline Mutual Verification Bar for Pending Shared Entries */}
      {isPending && (needsMyVerification || iInitiatedPending) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
          {needsMyVerification ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onVerifyEntry?.(expense.id, 'verify');
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black hover:opacity-90"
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
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.1]"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Decline</span>
              </button>
            </>
          ) : (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">Waiting for verification</span>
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

      {/* Expanded Split Receipt + Immutability Lock */}
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3">
          {!isSettlement && !isSolo && (
            <div className="space-y-1.5 font-mono-num text-xs">
              {(expense.splits || []).map((split) => {
                const member =
                  split.memberId === 'you'
                    ? { name: 'You', id: 'you' }
                    : friendsMap[split.memberId] || { name: 'Friend', id: split.memberId };

                return (
                  <div key={split.memberId} className="flex items-baseline text-zinc-300">
                    {split.memberId !== 'you' ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectFriend(split.memberId);
                        }}
                        className="hover:text-white hover:underline"
                      >
                        {member.name}
                      </button>
                    ) : (
                      <span>You</span>
                    )}
                    <span className="receipt-leader" />
                    <span className="font-medium text-white">
                      {formatRupees(split.amountPaise)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="inline-flex items-center gap-1.5 font-mono-num text-[11px] text-zinc-500">
              {!isSolo && <Lock className="h-3 w-3" />}
              <span>{isSolo ? expense.time || 'Personal' : `Locked · ${integrityDigest}`}</span>
            </span>

            {(mutationPerms.canEdit || mutationPerms.canDelete) && (
              <div className="flex shrink-0 items-center gap-1.5">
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
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
                    aria-label={`Delete ${expense.title}`}
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
