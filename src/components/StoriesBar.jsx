import React, { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';
import { getFirstName, sortFriendsByBalanceAmount } from '../engine/immutableLedger.js';

/**
 * 60-30-10 Stories Strip:
 * - Bigger avatars (66px rings)
 * - First name only
 * - Sorted strictly by balance magnitude (largest rupee amounts first)
 * - Red & green numbers for visual distinction
 */
export function StoriesBar({
  user,
  friends,
  ledgerSummary,
  activeFriendId,
  pulsingFriendIds = [],
  onSelectFriend,
  onResetFilter,
  onOpenProfile,
  onOpenAddFriend,
}) {
  const { overallNetPaise = 0, byFriend } = ledgerSummary;
  const isAllSelected = !activeFriendId;

  const sortedFriends = useMemo(
    () => sortFriendsByBalanceAmount(friends, byFriend),
    [friends, byFriend]
  );

  let youPillClass = 'bg-[#1A1A20] text-zinc-300';
  let youPillText = 'All';
  if (overallNetPaise > 0) {
    youPillClass = 'bg-emerald-500/15 text-[#4ADE80]';
    youPillText = formatRupees(overallNetPaise, { signed: true, compact: true, rounded: true });
  } else if (overallNetPaise < 0) {
    youPillClass = 'bg-red-500/15 text-[#F87171]';
    youPillText = formatRupees(overallNetPaise, { signed: true, compact: true, rounded: true });
  }

  return (
    <section
      aria-label="Friends"
      className="border-b border-white/[0.08] bg-black px-3.5 pb-4 pt-3 sm:px-4"
    >
      <div className="no-scrollbar flex items-start gap-4 overflow-x-auto pb-0.5 pt-0.5">
        {/* Node 0: You (tapping opens Profile section) */}
        <button
          type="button"
          onClick={onOpenProfile || onResetFilter}
          className="group flex w-[78px] shrink-0 flex-col items-center focus:outline-none"
          title="Profile"
        >
          <div
            className={`relative flex h-[66px] w-[66px] items-center justify-center rounded-full p-[3px] transition-transform duration-150 group-active:scale-95 ${
              isAllSelected ? 'border-2 border-white' : 'border border-white/25'
            }`}
          >
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#121216]">
              <FunkyLogo
                avatarId={user.avatarId}
                avatarUrl={user.avatarUrl}
                accentColor="#FFFFFF"
                size={56}
              />
            </div>
          </div>

          <span className="mt-2 max-w-full truncate text-[13px] font-medium text-white">
            You
          </span>

          <span
            className={`mt-1 inline-flex items-center justify-center rounded-full px-2.5 py-[3px] font-mono-num text-[11px] font-semibold leading-none ${youPillClass}`}
          >
            {youPillText}
          </span>
        </button>

        {/* Sorted Friend Stories (First Name Only) */}
        {sortedFriends.map((friend) => {
          const stats = byFriend[friend.id] || { netPaise: 0 };
          const net = stats.netPaise;
          const isSelected = activeFriendId === friend.id;
          const isPulsing = pulsingFriendIds.includes(friend.id);
          const firstName = getFirstName(friend.name);

          let ringClass = 'border border-white/15';
          let pillClass = 'bg-[#16161B] text-zinc-500';
          let shareText = '₹0';

          if (net > 0) {
            ringClass = 'border-2 border-[#4ADE80]/80';
            pillClass = 'bg-emerald-500/15 text-[#4ADE80]';
            shareText = formatRupees(net, { signed: true, rounded: true });
          } else if (net < 0) {
            ringClass = 'border-2 border-[#F87171]/80';
            pillClass = 'bg-red-500/15 text-[#F87171]';
            shareText = formatRupees(net, { signed: true, rounded: true });
          }

          return (
            <button
              key={friend.id}
              type="button"
              onClick={() => onSelectFriend(friend.id)}
              className="group flex w-[78px] shrink-0 flex-col items-center focus:outline-none"
            >
              <div
                className={`relative flex h-[66px] w-[66px] items-center justify-center rounded-full p-[3px] transition-all duration-150 group-active:scale-95 ${ringClass} ${
                  isSelected ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : ''
                } ${isPulsing ? 'animate-live-pulse scale-105' : ''}`}
              >
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#121216]">
                  <FunkyLogo
                    avatarId={friend.avatarId}
                    avatarUrl={friend.avatarUrl}
                    accentColor="#E4E4E7"
                    size={56}
                  />
                </div>
              </div>

              <span
                className={`mt-2 max-w-full truncate text-[13px] ${
                  isSelected ? 'font-semibold text-white' : 'font-medium text-zinc-200'
                }`}
              >
                {firstName}
              </span>

              <span
                className={`mt-1 inline-flex items-center justify-center rounded-full px-2.5 py-[3px] font-mono-num text-[11px] font-semibold leading-none ${pillClass}`}
              >
                {shareText}
              </span>
            </button>
          );
        })}

        {/* + Add Friend */}
        <button
          type="button"
          onClick={onOpenAddFriend}
          className="group flex w-[72px] shrink-0 flex-col items-center focus:outline-none"
        >
          <div className="flex h-[66px] w-[66px] items-center justify-center rounded-full border border-dashed border-zinc-700 bg-[#121216] text-zinc-300 transition-colors group-hover:border-white group-hover:text-white group-active:scale-95">
            <Plus className="h-6 w-6" strokeWidth={2} />
          </div>
          <span className="mt-2 text-[13px] font-medium text-zinc-400 group-hover:text-white">
            Add
          </span>
        </button>
      </div>
    </section>
  );
}
