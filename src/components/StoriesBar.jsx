import React from 'react';
import { Plus } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';

/**
 * Minimal Monochrome Stories Bar:
 * - Node 0: You / Overall Net Standing (tap to reset to All)
 * - Friend Nodes: Status Ring -> First Name -> Crisp +/- Balance Pill
 * - + Add Friend Node
 */
export function StoriesBar({
  user,
  friends,
  ledgerSummary,
  activeFriendId,
  pulsingFriendIds = [],
  onSelectFriend,
  onResetFilter,
  onOpenAddFriend,
}) {
  const { overallNetPaise = 0, byFriend } = ledgerSummary;
  const isAllSelected = !activeFriendId;

  let youPillClass = 'bg-white/[0.06] text-zinc-400';
  let youPillText = 'All';
  if (overallNetPaise > 0) {
    youPillClass = 'bg-[#A3E635]/15 text-[#A3E635]';
    youPillText = formatRupees(overallNetPaise, { signed: true, compact: true });
  } else if (overallNetPaise < 0) {
    youPillClass = 'bg-[#EF4444]/15 text-[#EF4444]';
    youPillText = formatRupees(overallNetPaise, { signed: true, compact: true });
  }

  return (
    <section
      aria-label="Friend Balances"
      className="border-b border-white/[0.06] bg-[#0A0A0C] px-3 pb-3 pt-2.5"
    >
      <div className="no-scrollbar flex items-start gap-3.5 overflow-x-auto pb-0.5 pt-0.5">
        {/* Node 0: YOU */}
        <button
          type="button"
          onClick={onResetFilter}
          className="group flex w-[62px] shrink-0 flex-col items-center focus:outline-none"
          title="View all expenses"
        >
          <div
            className={`relative flex h-[52px] w-[52px] items-center justify-center rounded-full p-[2px] transition-transform duration-150 group-active:scale-95 ${
              isAllSelected ? 'border-2 border-white/80' : 'border border-white/20'
            }`}
          >
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#111215]">
              <FunkyLogo
                avatarId={user.avatarId}
                avatarUrl={user.avatarUrl}
                accentColor="#F5F5F7"
                size={44}
              />
            </div>
          </div>

          <span className="mt-1.5 max-w-full truncate text-[11px] font-medium text-zinc-200">
            You
          </span>

          <span
            className={`mt-0.5 inline-flex items-center justify-center rounded-full px-2 py-[2px] font-mono-num text-[9.5px] font-semibold leading-none ${youPillClass}`}
          >
            {youPillText}
          </span>
        </button>

        {/* Friend Story Nodes */}
        {friends.map((friend) => {
          const stats = byFriend[friend.id] || { netPaise: 0 };
          const net = stats.netPaise;
          const isSelected = activeFriendId === friend.id;
          const isPulsing = pulsingFriendIds.includes(friend.id);

          let ringClass = 'border-[1.5px] border-dashed border-zinc-700';
          let pillClass = 'bg-white/[0.05] text-zinc-500';
          let shareText = 'Settled';

          if (net > 0) {
            ringClass = 'border-2 border-[#A3E635]/80';
            pillClass = 'bg-[#A3E635]/15 text-[#A3E635]';
            shareText = formatRupees(net, { signed: true });
          } else if (net < 0) {
            ringClass = 'border-2 border-[#EF4444]/85';
            pillClass = 'bg-[#EF4444]/15 text-[#EF4444]';
            shareText = formatRupees(net, { signed: true });
          }

          return (
            <button
              key={friend.id}
              type="button"
              onClick={() => onSelectFriend(friend.id)}
              className="group flex w-[62px] shrink-0 flex-col items-center focus:outline-none"
            >
              <div
                className={`relative flex h-[52px] w-[52px] items-center justify-center rounded-full p-[2.5px] transition-all duration-150 group-active:scale-95 ${ringClass} ${
                  isSelected ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#0A0A0C]' : ''
                } ${isPulsing ? 'animate-live-pulse scale-105' : ''}`}
              >
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#111215]">
                  <FunkyLogo
                    avatarId={friend.avatarId}
                    avatarUrl={friend.avatarUrl}
                    accentColor="#E4E4E7"
                    size={44}
                  />
                </div>
              </div>

              <span
                className={`mt-1.5 max-w-full truncate text-[11px] font-medium ${
                  isSelected ? 'font-semibold text-white' : 'text-zinc-300'
                }`}
              >
                {friend.name}
              </span>

              <span
                className={`mt-0.5 inline-flex items-center justify-center rounded-full px-2 py-[2px] font-mono-num text-[9.5px] font-semibold leading-none ${pillClass}`}
              >
                {shareText}
              </span>
            </button>
          );
        })}

        {/* + Add Friend Node */}
        <button
          type="button"
          onClick={onOpenAddFriend}
          className="group flex w-[56px] shrink-0 flex-col items-center focus:outline-none"
        >
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full border border-dashed border-zinc-700 bg-[#141518] text-zinc-400 transition-colors group-hover:border-zinc-400 group-hover:text-white group-active:scale-95">
            <Plus className="h-5 w-5" strokeWidth={2} />
          </div>
          <span className="mt-1.5 text-[11px] font-medium text-zinc-400 group-hover:text-white">
            Add
          </span>
        </button>
      </div>
    </section>
  );
}
