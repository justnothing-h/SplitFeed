import React from 'react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';

/**
 * Minimal ambient companion side-panel on wide screens (lg+),
 * inspired by Screenshot 2's dark ambient glass cards.
 */
export function DiagnosticsPanel({
  friends,
  ledgerSummary,
  onSelectFriend,
  dataMode = 'local',
  realtimeConnected = false,
}) {
  const { myTrueSpendPaise, overallNetPaise, byFriend } = ledgerSummary;

  return (
    <aside className="hidden lg:sticky lg:top-6 lg:flex lg:h-fit lg:w-64 xl:w-72 lg:shrink-0 lg:flex-col lg:gap-3.5">
      {/* Ambient Net Summary Card (Screenshot 2 inspired) */}
      <div className="ambient-card-neutral relative overflow-hidden rounded-[22px] p-4">
        <div className="flex items-center justify-between">
          <span className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-400">
            NET BALANCE
          </span>
          <span className="font-mono-num text-[10px] text-zinc-500">
            {dataMode === 'cloud' ? (realtimeConnected ? '● LIVE' : 'CLOUD') : 'LOCAL'}
          </span>
        </div>

        <p className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-white">
          {formatRupees(overallNetPaise, { signed: overallNetPaise !== 0 })}
        </p>

        {/* Minimal Ambient Wave */}
        <svg viewBox="0 0 240 44" className="mt-2 h-9 w-full" aria-hidden="true">
          <path
            d="M0 32 C40 32, 60 12, 100 22 C140 32, 170 8, 240 16"
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="172" cy="14" r="3.5" fill="#F5F5F7" />
        </svg>

        <div className="mt-1 flex items-center justify-between font-mono-num text-[10px] text-zinc-400">
          <span>TRUE SPEND</span>
          <span className="font-semibold text-zinc-200">
            {formatRupees(myTrueSpendPaise)}
          </span>
        </div>
      </div>

      {/* Minimal Friend List */}
      <div className="ambient-card-neutral rounded-[22px] p-4">
        <span className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-400">
          BALANCES
        </span>

        <div className="mt-3 space-y-1.5">
          {friends.map((friend) => {
            const net = byFriend[friend.id]?.netPaise ?? 0;
            return (
              <button
                key={friend.id}
                type="button"
                onClick={() => onSelectFriend(friend.id)}
                className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FunkyLogo
                    avatarId={friend.avatarId}
                    avatarUrl={friend.avatarUrl}
                    accentColor="#E4E4E7"
                    size={24}
                  />
                  <span className="truncate text-xs font-medium text-zinc-200">
                    {friend.name}
                  </span>
                </div>
                <span
                  className={`font-mono-num text-xs font-semibold ${
                    net > 0
                      ? 'text-[#A3E635]'
                      : net < 0
                        ? 'text-[#EF4444]'
                        : 'text-zinc-500'
                  }`}
                >
                  {formatRupees(net, { signed: net !== 0 })}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
