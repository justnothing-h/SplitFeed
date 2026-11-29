import React, { useState } from 'react';
import { Pencil, Trash2, ShieldCheck } from 'lucide-react';
import { analyzeExpenseForYou, formatRupees } from '../engine/ledger.js';

/**
 * Minimal Monochrome Expense Feed Card matching Screenshot 1:
 * - Collapsed (default): Title + single-line payer subtitle on left, big pixel-mono +/- score on right.
 * - Expanded (on tap): Dotted-leader receipt breakdown (`You ---- ₹80`), subtle Edit/Delete, and Audit Trail.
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

  // Big pixel-mono score on the right (exact match to Screenshot 1: -30 red, +160 gold/white)
  let bigFigureText = formatRupees(expense.totalPaise, { compact: true });
  let bigFigureColor = 'text-zinc-100';

  if (isSettlement) {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-400';
  } else if (!isSolo) {
    if (analysis.netImpactPaise > 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true, compact: true });
      bigFigureColor = expanded ? 'text-white' : 'text-[#FACC15]';
    } else if (analysis.netImpactPaise < 0) {
      bigFigureText = formatRupees(analysis.netImpactPaise, { signed: true, compact: true });
      bigFigureColor = 'text-[#EF4444]';
    } else {
      bigFigureText = '0';
      bigFigureColor = 'text-zinc-500';
    }
  } else {
    bigFigureText = formatRupees(expense.totalPaise);
    bigFigureColor = 'text-zinc-200';
  }

  // Single concise subtitle line
  let subtitle = '';
  if (isSettlement) {
    subtitle = `${payer.name} → ${recipient?.name || 'Friend'} • Settled`;
  } else if (isSolo) {
    subtitle = `You Paid ${formatRupees(expense.totalPaise)} • Solo`;
  } else if (expense.paidBy === 'you') {
    subtitle = `You Paid ${formatRupees(expense.totalPaise)}`;
  } else {
    subtitle = `Paid by ${payer.name}`;
  }

  const auditLogs = expense.auditLogs || [];
  const latestAudit = auditLogs[auditLogs.length - 1] || null;

  return (
    <article
      className={`brutal-card brutal-card-hover rounded-2xl px-4 py-3 ${
        isPulsing ? 'animate-live-pulse' : ''
      }`}
    >
      {/* Main Compact Row (Tap anywhere to toggle dotted receipt) */}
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
          <h3 className="truncate text-[15px] sm:text-[16px] font-bold tracking-tight text-white leading-snug">
            {expense.title}
          </h3>
          <p className="mt-0.5 truncate text-[11.5px] sm:text-[12px] text-zinc-400">
            {expense.paidBy !== 'you' && !isSettlement ? (
              <>
                Paid by{' '}
                <span className="underline decoration-zinc-600 underline-offset-2 text-zinc-300">
                  {payer.name}
                </span>
              </>
            ) : (
              subtitle
            )}
          </p>
        </div>

        <span
          className={`shrink-0 font-pixel text-[20px] sm:text-[24px] leading-none tracking-tight ${bigFigureColor}`}
        >
          {bigFigureText}
        </span>
      </div>

      {/* Expanded Receipt Dotted-Leader Breakdown (Screenshot 1 Card 3) */}
      {expanded && (
        <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-2.5">
          {!isSettlement && !isSolo && (
            <div className="space-y-1 font-mono-num text-[11.5px]">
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

          {/* Minimal Actions & Audit Trail inside expanded drawer */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {latestAudit ? (
                <>
                  <ShieldCheck className="h-3 w-3 shrink-0 text-zinc-500" />
                  <span className="truncate font-mono-num text-[9.5px] text-zinc-500">
                    {latestAudit.summaryText}
                  </span>
                </>
              ) : (
                <span className="font-mono-num text-[9.5px] text-zinc-500">
                  {expense.time || '12:00 PM'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {!isSettlement && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(expense);
                  }}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                  title="Edit"
                  aria-label={`Edit ${expense.title}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(expense.id);
                }}
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-[#EF4444]"
                title="Delete"
                aria-label={`Delete ${expense.title}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
