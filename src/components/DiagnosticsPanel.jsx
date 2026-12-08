import React from 'react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';
import { getFirstName, sortFriendsByBalanceAmount } from '../engine/immutableLedger.js';

/**
 * 60-30-10 Minimal Companion Panel on wide screens (lg+).
 */
export function DiagnosticsPanel({
  friends,
  ledgerSummary,
  onSelectFriend,
}) {
  const { myTrueSpendPaise, overallNetPaise, byFriend } = ledgerSummary;
  const sortedFriends = sortFriendsByBalanceAmount(friends, byFriend);

  return (
    <aside className="hidden lg:sticky lg:top-6 lg:flex lg:h-fit lg:w-64 xl:w-72 lg:shrink-0 lg:flex-col lg:gap-4">
      <div className="ambient-card-neutral relative overflow-hidden rounded-[24px] p-5">
        <span className="text-xs font-medium text-zinc-400">Net balance</span>
        <p
          className={`mt-1.5 font-mono-num text-3xl font-bold tracking-tight ${
            overallNetPaise > 0
              ? 'text-[#4ADE80]'
              : overallNetPaise < 0
                ? 'text-[#F87171]'
                : 'text-white'
          }`}
        >
          {formatRupees(overallNetPaise, { signed: overallNetPaise !== 0, rounded: true })}
        </p>

        <svg viewBox="0 0 240 44" className="mt-3 h-9 w-full" aria-hidden="true">
          <path
            d="M0 32 C40 32, 60 12, 100 22 C140 32, 170 8, 240 16"
            fill="none"
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="172" cy="14" r="3.5" fill="#FFFFFF" />
        </svg>

        <div className="mt-2 flex items-center justify-between font-mono-num text-xs text-zinc-400">
          <span>Spent</span>
          <span className="font-semibold text-white">{formatRupees(myTrueSpendPaise, { rounded: true })}</span>
        </div>
      </div>

      <div className="ambient-card-neutral rounded-[24px] p-5">
        <span className="text-xs font-medium text-zinc-400">Balances</span>

        <div className="mt-3 space-y-2">
          {sortedFriends.length === 0 ? (
            <p className="text-xs text-zinc-500">No friends yet</p>
          ) : (
            sortedFriends.map((friend) => {
              const net = byFriend[friend.id]?.netPaise ?? 0;
              return (
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => onSelectFriend(friend.id)}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FunkyLogo
                      avatarId={friend.avatarId}
                      avatarUrl={friend.avatarUrl}
                      accentColor="#E4E4E7"
                      size={28}
                    />
                    <span className="truncate text-sm font-medium text-zinc-200">
                      {getFirstName(friend.name)}
                    </span>
                  </div>
                  <span
                    className={`font-mono-num text-sm font-semibold ${
                      net > 0 ? 'text-[#4ADE80]' : net < 0 ? 'text-[#F87171]' : 'text-zinc-500'
                    }`}
                  >
                    {formatRupees(net, { signed: net !== 0, rounded: true })}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
