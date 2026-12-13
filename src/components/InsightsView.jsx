import React, { useState, useMemo } from 'react';
import { Download, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { formatRupees } from '../engine/ledger.js';
import { getFirstName } from '../engine/immutableLedger.js';
import {
  getAvailableMonths,
  formatMonthLabel,
  computeMonthlyCategoryBreakdown,
  computeFriendLeaderboard,
  generateLedgerCSV,
  generateLedgerJSON,
} from '../engine/analytics.js';
import { generateHomepageLedgerPDF } from '../engine/pdfExport.js';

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
 * Monochrome Analytics & Balances View inspired by the attached reference UI.
 */
export function InsightsView({
  user = null,
  friends,
  expenses,
  friendsMap,
  ledgerSummary,
  onSelectFriend,
  onExportToast,
}) {
  const months = useMemo(() => getAvailableMonths(expenses), [expenses]);
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [viewMode, setViewMode] = useState('spend'); // 'spend' | 'balances'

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
    triggerDownload(csv, `outlays-ledger-${stamp}.csv`, 'text/csv;charset=utf-8;');
    onExportToast?.('CSV Exported', `Downloaded outlays-ledger-${stamp}.csv`);
  };

  const handleExportJSON = () => {
    const json = generateLedgerJSON(friends, expenses, ledgerSummary);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(json, `outlays-ledger-${stamp}.json`, 'application/json;charset=utf-8;');
    onExportToast?.('JSON Exported', `Downloaded outlays-ledger-${stamp}.json`);
  };

  const handleExportPDF = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const pdfBytes = generateHomepageLedgerPDF({
      expenses,
      friendsMap,
      ledgerSummary,
      userName: user?.name || '',
      exportedDate: stamp,
    });
    triggerDownload(pdfBytes, `outlays-ledger-${stamp}.pdf`, 'application/pdf');
    onExportToast?.('PDF Exported', `Downloaded outlays-ledger-${stamp}.pdf`);
  };

  return (
    <section aria-label="Insights" className="space-y-4 p-4">
      {/* Segmented White Pill Toggle (matching reference Income / Outcome pill) */}
      <div className="mx-auto flex w-full max-w-xs items-center rounded-full border border-white/10 bg-[#0E0E12] p-1">
        <button
          type="button"
          onClick={() => setViewMode('spend')}
          className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
            viewMode === 'spend' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Spend
        </button>
        <button
          type="button"
          onClick={() => setViewMode('balances')}
          className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
            viewMode === 'balances' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Balances
        </button>
      </div>

      {viewMode === 'spend' ? (
        <>
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            {['ALL', ...months].map((mKey) => {
              const active = selectedMonth === mKey;
              return (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => setSelectedMonth(mKey)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                  }`}
                >
                  {formatMonthLabel(mKey)}
                </button>
              );
            })}
          </div>

          <div className="ambient-card-neutral rounded-[24px] p-5">
            <span className="text-xs font-medium text-zinc-400">
              Spent · {formatMonthLabel(selectedMonth)}
            </span>

            <p className="mt-1.5 font-mono-num text-3xl font-bold tracking-tight text-white">
              {formatRupees(categoryData.totalPersonalSpendPaise, { rounded: true })}
            </p>

            <div className="mt-5 space-y-3.5">
              {categoryData.categories.length === 0 ? (
                <p className="py-4 text-center text-sm text-zinc-500">
                  No verified spending in this period.
                </p>
              ) : (
                categoryData.categories.map((cat) => (
                  <div key={cat.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-zinc-200">{cat.label}</span>
                      <span className="font-mono-num font-semibold text-white">
                        {formatRupees(cat.paise, { rounded: true })}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-white transition-all duration-300"
                        style={{ width: `${Math.max(4, cat.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="ambient-card-lime rounded-[24px] p-5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#4ADE80]">
              <ArrowDownLeft className="h-4 w-4" />
              <span>Owed to you</span>
            </div>
            <div className="mt-3 space-y-2">
              {leaderboard.owedToYou.length === 0 ? (
                <p className="text-sm text-zinc-500">None</p>
              ) : (
                leaderboard.owedToYou.map((row) => (
                  <button
                    key={row.friend.id}
                    type="button"
                    onClick={() => onSelectFriend(row.friend.id)}
                    className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/[0.05]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FunkyLogo
                        avatarId={row.friend.avatarId}
                        avatarUrl={row.friend.avatarUrl}
                        accentColor="#FFFFFF"
                        size={30}
                      />
                      <span className="truncate text-sm font-medium text-white">
                        {getFirstName(row.friend.name)}
                      </span>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-[#4ADE80]">
                      +{formatRupees(row.netPaise, { rounded: true })}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="ambient-card-red rounded-[24px] p-5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#F87171]">
              <ArrowUpRight className="h-4 w-4" />
              <span>You owe</span>
            </div>
            <div className="mt-3 space-y-2">
              {leaderboard.youOwe.length === 0 ? (
                <p className="text-sm text-zinc-500">None</p>
              ) : (
                leaderboard.youOwe.map((row) => (
                  <button
                    key={row.friend.id}
                    type="button"
                    onClick={() => onSelectFriend(row.friend.id)}
                    className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/[0.05]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FunkyLogo
                        avatarId={row.friend.avatarId}
                        avatarUrl={row.friend.avatarUrl}
                        accentColor="#D4D4D8"
                        size={30}
                      />
                      <span className="truncate text-sm font-medium text-zinc-200">
                        {getFirstName(row.friend.name)}
                      </span>
                    </div>
                    <span className="font-mono-num text-sm font-semibold text-[#F87171]">
                      {formatRupees(row.netPaise, { signed: true, rounded: true })}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Minimal Export Bar */}
      <div className="brutal-card flex flex-wrap items-center justify-between gap-3 rounded-[22px] p-4">
        <span className="text-sm font-medium text-zinc-300">Export ledger</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPDF}
            className="brutal-btn inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="brutal-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJSON}
            className="brutal-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON</span>
          </button>
        </div>
      </div>
    </section>
  );
}
