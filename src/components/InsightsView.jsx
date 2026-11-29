import React, { useState, useMemo } from 'react';
import { Download, ArrowUpRight, ArrowDownLeft, CheckCircle2 } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';
import {
  getAvailableMonths,
  formatMonthLabel,
  computeMonthlyCategoryBreakdown,
  computeFriendLeaderboard,
  generateLedgerCSV,
  generateLedgerJSON,
} from '../engine/analytics.js';

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Minimal Ambient "Insights" Tab (Phase 4):
 * - Monthly Category Breakdown (strictly Your Personal Share)
 * - Friend Lending / Borrowing Leaderboard
 * - 1-Click CSV & JSON Export
 */
export function InsightsView({
  friends,
  expenses,
  friendsMap,
  ledgerSummary,
  onSelectFriend,
  onExportToast,
}) {
  const months = useMemo(() => getAvailableMonths(expenses), [expenses]);
  const [selectedMonth, setSelectedMonth] = useState('ALL');

  const categoryData = useMemo(
    () => computeMonthlyCategoryBreakdown(expenses, selectedMonth),
    [expenses, selectedMonth]
  );

  const leaderboard = useMemo(
    () => computeFriendLeaderboard(friends, expenses),
    [friends, expenses]
  );

  const handleExportCSV = () => {
    const csv = generateLedgerCSV(expenses, friendsMap);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(csv, `splitfeed-ledger-${stamp}.csv`, 'text/csv;charset=utf-8;');
    onExportToast?.('CSV Exported', `Downloaded splitfeed-ledger-${stamp}.csv`);
  };

  const handleExportJSON = () => {
    const json = generateLedgerJSON(friends, expenses, ledgerSummary);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(json, `splitfeed-ledger-${stamp}.json`, 'application/json;charset=utf-8;');
    onExportToast?.('JSON Exported', `Downloaded splitfeed-ledger-${stamp}.json`);
  };

  return (
    <section aria-label="Insights and Analytics" className="space-y-4 p-3 sm:p-4">
      {/* Month Filter Pills */}
      <div className="flex items-center justify-between gap-2">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {['ALL', ...months].map((mKey) => {
            const active = selectedMonth === mKey;
            return (
              <button
                key={mKey}
                type="button"
                onClick={() => setSelectedMonth(mKey)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-white text-[#0A0A0C]'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                }`}
              >
                {formatMonthLabel(mKey)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero Personal Share Card (Screenshot 2 Ambient Dark Style) */}
      <div className="ambient-card-neutral relative overflow-hidden rounded-[22px] p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-400">
            TRUE PERSONAL SPEND • {formatMonthLabel(selectedMonth).toUpperCase()}
          </span>
        </div>

        <p className="mt-2 font-pixel text-2xl sm:text-3xl text-white">
          {formatRupees(categoryData.totalPersonalSpendPaise)}
        </p>
        <p className="mt-1 text-[11px] text-zinc-400">
          Your personal share only — excludes amounts lent to friends &amp; settlements.
        </p>

        {/* Category Progress Bars */}
        <div className="mt-4 space-y-2.5">
          {categoryData.categories.length === 0 ? (
            <p className="py-3 text-center font-mono-num text-xs text-zinc-500">
              No personal spend in this period.
            </p>
          ) : (
            categoryData.categories.map((cat) => (
              <div key={cat.categoryId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                    <span>{cat.emoji}</span>
                    <span>{cat.label}</span>
                    <span className="font-mono-num text-[10px] text-zinc-500">
                      ({cat.count})
                    </span>
                  </span>
                  <span className="font-mono-num font-semibold text-white">
                    {formatRupees(cat.paise)}{' '}
                    <span className="text-[10px] text-zinc-500">
                      {cat.percentage}%
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(4, cat.percentage)}%`,
                      backgroundColor: cat.color,
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Friend Lending / Borrowing Leaderboard */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="ambient-card-lime rounded-[22px] p-4">
          <div className="flex items-center gap-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#A3E635]">
            <ArrowDownLeft className="h-3.5 w-3.5" />
            <span>OWES YOU</span>
          </div>
          <div className="mt-3 space-y-2">
            {leaderboard.owedToYou.length === 0 ? (
              <p className="text-xs text-zinc-500">Nobody owes you right now.</p>
            ) : (
              leaderboard.owedToYou.map((row) => (
                <button
                  key={row.friend.id}
                  type="button"
                  onClick={() => onSelectFriend(row.friend.id)}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FunkyLogo
                      avatarId={row.friend.avatarId}
                      avatarUrl={row.friend.avatarUrl}
                      accentColor={row.friend.accentColor}
                      size={26}
                    />
                    <span className="truncate text-xs font-medium text-zinc-200">
                      {row.friend.name}
                    </span>
                  </div>
                  <span className="font-mono-num text-xs font-semibold text-[#A3E635]">
                    +{formatRupees(row.netPaise)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="ambient-card-red rounded-[22px] p-4">
          <div className="flex items-center gap-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#EF4444]">
            <ArrowUpRight className="h-3.5 w-3.5" />
            <span>YOU OWE</span>
          </div>
          <div className="mt-3 space-y-2">
            {leaderboard.youOwe.length === 0 ? (
              <p className="text-xs text-zinc-500">You owe nobody right now.</p>
            ) : (
              leaderboard.youOwe.map((row) => (
                <button
                  key={row.friend.id}
                  type="button"
                  onClick={() => onSelectFriend(row.friend.id)}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FunkyLogo
                      avatarId={row.friend.avatarId}
                      avatarUrl={row.friend.avatarUrl}
                      accentColor={row.friend.accentColor}
                      size={26}
                    />
                    <span className="truncate text-xs font-medium text-zinc-200">
                      {row.friend.name}
                    </span>
                  </div>
                  <span className="font-mono-num text-xs font-semibold text-[#EF4444]">
                    {formatRupees(row.netPaise, { signed: true })}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {leaderboard.settled.length > 0 && (
        <div className="brutal-card flex flex-wrap items-center gap-2 rounded-2xl px-3.5 py-2.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-zinc-500" />
          <span className="font-mono-num text-[10px] uppercase text-zinc-500">
            SETTLED ({leaderboard.settled.length}):
          </span>
          <span className="text-xs text-zinc-400">
            {leaderboard.settled.map((r) => r.friend.name).join(', ')}
          </span>
        </div>
      )}

      {/* 1-Click CSV & JSON Ledger Export */}
      <div className="brutal-card flex flex-col gap-2.5 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
            LEDGER BACKUP
          </p>
          <p className="text-xs text-zinc-300">
            Export {expenses.length} transactions with exact paise breakdown
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="brutal-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2 font-mono-num text-[11px] font-bold text-[#0A0A0C] sm:flex-none"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJSON}
            className="brutal-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 font-mono-num text-[11px] font-bold text-white hover:bg-white/[0.08] sm:flex-none"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON</span>
          </button>
        </div>
      </div>
    </section>
  );
}
