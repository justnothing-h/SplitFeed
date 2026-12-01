import React, { useState } from 'react';
import { Pencil, Trash2, ShieldCheck, ChevronDown } from 'lucide-react';
import { analyzeExpenseForYou, formatRupees } from '../engine/ledger.js';

/**
 * Minimal Monochrome Expense Feed Card:
 * - Collapsed: Clear title & single-line payer context on left; unified color (+/- ₹) on right.
 * - Expanded: Receipt split breakdown (`Member ---- ₹amount`) + explicit Edit / Delete buttons.
 */
export function FeedCard({
  expense,
  friendsMap,
  onEdit,
  onDelete,
  onSelectFriend,
  isPulsing = false,
}) {
  const [expanded, setExpanded] = useState(false);

  const analysis = analyzeExpenseForYou(expense);
  const isSettlement = expense.type === 'settlement';
  const isSolo = analysis.kind === 'solo';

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

  // Unified semantic colors across entire app:
  // #A3E635 (lime) = owed to you (+₹), #EF4444 (red) = you owe (-₹), zinc = solo/settled
  let bigFigureText = formatRupees(expense.totalPaise);
  let bigFigureColor = 'text-zinc-100';
  let impactHint = '';

  if (isSettlement) {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-300';
    impactHint = 'Settled';
  } else if (!isSolo) {
    if (analysis.netImpactPaise > 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true });
      bigFigureColor = 'text-[#A3E635]';
      impactHint = 'Owed to you';
    } else if (analysis.netImpactPaise < 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true });
      bigFigureColor = 'text-[#EF4444]';
      impactHint = 'You owe';
    } else {
      bigFigureText = '₹0';
      bigFigureColor = 'text-zinc-500';
      impactHint = 'Settled';
    }
  } else {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-100';
    impactHint = 'Solo';
  }

  let subtitle = '';
  if (isSettlement) {
    subtitle = `${payer.name} → ${recipient?.name || 'Friend'}`;
  } else if (isSolo) {
    subtitle = 'Personal expense';
  } else if (expense.paidBy === 'you') {
    subtitle = `You paid ${formatRupees(expense.totalPaise)} total`;
  } else {
    subtitle = `${payer.name} paid ${formatRupees(expense.totalPaise)} total`;
  }

  const auditLogs = expense.auditLogs || [];
  const latestAudit = auditLogs[auditLogs.length - 1] || null;

  return (
    <article
      className={`brutal-card brutal-card-hover rounded-2xl px-4 py-3 ${
        isPulsing ? 'animate-live-pulse' : ''
      }`}
    >
      {/* Main Compact Row */}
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
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[14.5px] sm:text-[15.5px] font-semibold tracking-tight text-white">
              {expense.title}
            </h3>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-zinc-600 transition-transform duration-150 ${
                expanded ? 'rotate-180 text-zinc-400' : ''
              }`}
            />
          </div>
          <p className="mt-0.5 truncate text-[11.5px] text-zinc-400">{subtitle}</p>
        </div>

        <div className="shrink-0 text-right">
          <span
            className={`block font-mono-num text-[15px] sm:text-[17px] font-bold tracking-tight ${bigFigureColor}`}
          >
            {bigFigureText}
          </span>
          <span className="block font-mono-num text-[9.5px] text-zinc-500">
            {impactHint}
          </span>
        </div>
      </div>

      {/* Expanded Receipt Breakdown & Actions */}
      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-2.5">
          {!isSettlement && !isSolo && (
            <div className="space-y-1.5 font-mono-num text-[11.5px]">
              {(expense.splits || []).map((split) => {
                const member =
                  split.memberId === 'you'
                    ? { name: 'You', id: 'you' }
                    : friendsMap[split.memberId] || { name: 'Friend', id: split.memberId };

                return (
                  <div
                    key={split.memberId}
                    className="flex items-baseline text-zinc-300"
                  >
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
                    <span className="font-medium text-zinc-200">
                      {formatRupees(split.amountPaise)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Timestamp / Audit + Clean Labeled Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              {latestAudit ? (
                <>
                  <ShieldCheck className="h-3 w-3 shrink-0 text-zinc-500" />
                  <span className="truncate font-mono-num text-[10px] text-zinc-500">
                    {latestAudit.summaryText}
                  </span>
                </>
              ) : (
                <span className="font-mono-num text-[10px] text-zinc-500">
                  {expense.time || '12:00 PM'}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {!isSettlement && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(expense);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono-num text-[10px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                  aria-label={`Edit ${expense.title}`}
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit</span>
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(expense.id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono-num text-[10px] font-medium text-zinc-400 transition-colors hover:border-[#EF4444]/40 hover:bg-[#EF4444]/10 hover:text-[#EF4444]"
                aria-label={`Delete ${expense.title}`}
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
