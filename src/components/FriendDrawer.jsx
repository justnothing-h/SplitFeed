import React from 'react';
import { X, Handshake, ArrowDownLeft, ArrowUpRight, Plus, QrCode } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { FeedCard } from './FeedCard.jsx';
import { formatRupees } from '../engine/ledger.js';

/**
 * 1-on-1 Friend Ledger Drawer
 * Opened by clicking any friend's Story node.
 * Shows Gross Receivable, Gross Payable, Settled, Net Balance, 1-Tap Settle Up,
 * and the filtered feed of shared bills with that friend.
 */
export function FriendDrawer({
  friend,
  stats,
  sharedExpenses,
  user,
  friendsMap,
  onClose,
  onSettleUp,
  onQuickSettle,
  onLogWithFriend,
  onEditExpense,
  onDeleteExpense,
}) {
  if (!friend) return null;

  const net = stats?.netPaise ?? 0;
  const grossReceivable = stats?.grossReceivablePaise ?? 0;
  const grossPayable = stats?.grossPayablePaise ?? 0;
  const netSettled =
    (stats?.settledFromFriendPaise ?? 0) - (stats?.settledToFriendPaise ?? 0);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[#232736] bg-[#0B0C12] shadow-2xl sm:rounded-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#232736] bg-[#12141D] px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div
              className={`rounded-full p-[2.5px] ${
                net > 0
                  ? 'border-2 border-[#CCFF00]'
                  : net < 0
                    ? 'border-2 border-[#FF3366]'
                    : 'border-2 border-dashed border-[#334155]'
              }`}
            >
              <FunkyLogo
                avatarId={friend.avatarId}
                avatarUrl={friend.avatarUrl}
                accentColor={friend.accentColor}
                size={42}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-white">
                  {friend.name}
                </h2>
                {friend.isShadow !== undefined && (
                  <span
                    className={`rounded px-1.5 py-[1px] font-mono-num text-[9px] font-bold uppercase ${
                      friend.isShadow
                        ? 'border border-[#FACC15]/40 bg-[#FACC15]/10 text-[#FACC15]'
                        : 'border border-[#CCFF00]/40 bg-[#CCFF00]/10 text-[#CCFF00]'
                    }`}
                  >
                    {friend.isShadow ? 'SHADOW' : 'LINKED'}
                  </span>
                )}
              </div>
              <p className="font-mono-num text-[11px] text-slate-400">
                {friend.handle || 'Local Friend'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#232736] bg-[#090A0F] p-1.5 text-slate-400 hover:text-white"
            aria-label="Close friend ledger"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 1-on-1 Ledger Math Breakdown */}
        <div className="border-b border-[#232736] bg-[#0E1017] p-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[#232736] bg-[#12141D] p-2.5">
              <div className="flex items-center gap-1 font-mono-num text-[9px] font-bold uppercase text-slate-400">
                <ArrowDownLeft className="h-3 w-3 text-[#CCFF00]" />
                <span>GROSS OWE YOU</span>
              </div>
              <p className="mt-1 font-mono-num text-sm font-bold text-[#CCFF00]">
                {formatRupees(grossReceivable)}
              </p>
            </div>

            <div className="rounded-xl border border-[#232736] bg-[#12141D] p-2.5">
              <div className="flex items-center gap-1 font-mono-num text-[9px] font-bold uppercase text-slate-400">
                <ArrowUpRight className="h-3 w-3 text-[#FF3366]" />
                <span>GROSS YOU OWE</span>
              </div>
              <p className="mt-1 font-mono-num text-sm font-bold text-[#FF3366]">
                {formatRupees(grossPayable)}
              </p>
            </div>

            <div className="rounded-xl border border-[#232736] bg-[#12141D] p-2.5">
              <div className="font-mono-num text-[9px] font-bold uppercase text-slate-400">
                NET BALANCE
              </div>
              <p
                className={`mt-1 font-mono-num text-sm font-bold ${
                  net > 0
                    ? 'text-[#CCFF00]'
                    : net < 0
                      ? 'text-[#FF3366]'
                      : 'text-slate-300'
                }`}
              >
                {formatRupees(net, { signed: net !== 0 })}
              </p>
            </div>
          </div>

          {netSettled !== 0 && (
            <p className="mt-2 font-mono-num text-[10px] text-slate-400">
              Prior settlements factored:{' '}
              <span className="text-[#00F0FF] font-bold">
                {formatRupees(Math.abs(netSettled))}
              </span>{' '}
              ({netSettled > 0 ? `${friend.name} paid you` : `You paid ${friend.name}`})
            </p>
          )}

          {/* Action Row: Creditor 1-Tap Cash + UPI / Partial QR + Split */}
          <div className="mt-3 flex flex-wrap gap-2">
            {net > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onQuickSettle ? onQuickSettle(friend, net) : onSettleUp(friend, net)
                  }
                  className="brutal-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white bg-white px-3 py-2.5 font-mono-num text-xs font-bold uppercase text-[#0A0A0C] transition-all hover:opacity-90"
                >
                  <Handshake className="h-4 w-4" />
                  <span>1-Tap Cash (+{formatRupees(net)})</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSettleUp(friend, net)}
                  className="brutal-btn inline-flex items-center gap-1.5 rounded-xl border border-[#A3E635]/40 bg-[#A3E635]/10 px-3 py-2.5 font-mono-num text-xs font-bold text-[#A3E635] hover:bg-[#A3E635]/20"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>UPI / Partial</span>
                </button>
              </>
            ) : net < 0 ? (
              <button
                type="button"
                onClick={() => onSettleUp(friend, net)}
                className="brutal-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#A3E635] bg-[#A3E635] px-3 py-2.5 font-mono-num text-xs font-bold uppercase text-[#0A0A0C] transition-all hover:opacity-90"
              >
                <QrCode className="h-4 w-4" />
                <span>Pay via UPI / QR (-{formatRupees(Math.abs(net))})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="brutal-btn flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-[#232736] bg-[#171A24] px-3 py-2.5 font-mono-num text-xs font-bold uppercase text-slate-500"
              >
                <Handshake className="h-4 w-4" />
                <span>All Settled (₹0)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onLogWithFriend(friend.id)}
              className="brutal-btn inline-flex items-center gap-1 rounded-xl border border-[#232736] bg-[#12141D] px-3 py-2.5 font-mono-num text-xs font-bold text-white hover:border-[#CCFF00] hover:text-[#CCFF00]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Split</span>
            </button>
          </div>
          {net < 0 && (
            <p className="mt-2 font-mono-num text-[10px] text-zinc-400">
              Only <strong className="text-zinc-200">{friend.name}</strong> (who paid the split) can confirm Cash. Pay via UPI / QR to settle from your side.
            </p>
          )}
        </div>

        {/* Filtered Shared History */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
              SHARED LEDGER ({sharedExpenses.length})
            </span>
          </div>

          {sharedExpenses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#232736] p-6 text-center">
              <p className="text-xs text-slate-400">
                No shared expenses with {friend.name} yet.
              </p>
            </div>
          ) : (
            sharedExpenses.map((exp) => (
              <div key={exp.id}>
                <p className="mb-1 font-mono-num text-[10px] text-slate-500">{exp.date}</p>
                <FeedCard
                  expense={exp}
                  user={user}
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
