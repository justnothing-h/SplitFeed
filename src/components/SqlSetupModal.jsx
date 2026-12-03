import React, { useState, useEffect } from 'react';
import { Database, Copy, Check, RefreshCw, X } from 'lucide-react';
import schemaSql from '../../supabase/schema.sql?raw';
import phase3Sql from '../../supabase/phase3_realtime_audit.sql?raw';
import phase5Sql from '../../supabase/phase5_two_step_settlement.sql?raw';

/**
 * Shown in Cloud Mode if base tables, Realtime/Audit, or Two-Step Settlement RPCs aren't created yet.
 */
export function SqlSetupModal({
  isOpen,
  initialTab = 'phase2',
  onClose,
  onRetrySync,
  onSwitchLocal,
}) {
  const [copied, setCopied] = useState(false);
  const [activeSqlTab, setActiveSqlTab] = useState(initialTab); // 'phase2' | 'phase3' | 'phase5'

  useEffect(() => {
    if (isOpen) {
      setActiveSqlTab(initialTab);
      setCopied(false);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const activeSql =
    activeSqlTab === 'phase5'
      ? phase5Sql
      : activeSqlTab === 'phase3'
        ? phase3Sql
        : schemaSql;
  const activeFilename =
    activeSqlTab === 'phase5'
      ? 'supabase/phase5_two_step_settlement.sql'
      : activeSqlTab === 'phase3'
        ? 'supabase/phase3_realtime_audit.sql'
        : 'supabase/schema.sql';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSql);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="brutal-card max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#232736] pb-3">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[#00F0FF]" />
            <div>
              <span className="font-mono-num text-[10px] font-bold uppercase text-[#00F0FF]">
                SUPABASE SQL SETUP
              </span>
              <h2 className="font-display text-lg font-bold text-white">
                Run SQL in Supabase SQL Editor
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#232736] p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-[#090A0F] p-1">
          <button
            type="button"
            onClick={() => {
              setActiveSqlTab('phase2');
              setCopied(false);
            }}
            className={`rounded-lg py-1.5 font-mono-num text-[10px] font-bold ${
              activeSqlTab === 'phase2' ? 'bg-[#202331] text-[#00F0FF]' : 'text-slate-400'
            }`}
          >
            Phase 2 Base
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSqlTab('phase3');
              setCopied(false);
            }}
            className={`rounded-lg py-1.5 font-mono-num text-[10px] font-bold ${
              activeSqlTab === 'phase3' ? 'bg-[#202331] text-[#CCFF00]' : 'text-slate-400'
            }`}
          >
            Phase 3 Realtime
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSqlTab('phase5');
              setCopied(false);
            }}
            className={`rounded-lg py-1.5 font-mono-num text-[10px] font-bold ${
              activeSqlTab === 'phase5' ? 'bg-[#202331] text-[#A3E635]' : 'text-slate-400'
            }`}
          >
            2-Step Settle
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-300">
          {activeSqlTab === 'phase5'
            ? 'Run this migration in Supabase SQL Editor to enable Two-Step Mutual Approval Settlements (`settlement_requests` table + atomic approval RPCs).'
            : activeSqlTab === 'phase3'
              ? 'Run this Phase 3 migration in Supabase SQL Editor to enable Realtime live sync, Immutable Audit Logs, and Notification Center alerts.'
              : 'If setting up for the first time, run Base Schema first, then Phase 3 Realtime, then 2-Step Settle.'}
        </p>

        <div className="mt-3 flex items-center justify-between">
          <span className="font-mono-num text-[10px] text-slate-400">{activeFilename}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF] bg-[#00F0FF]/15 px-3 py-1 font-mono-num text-xs font-bold text-[#00F0FF]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'COPIED SQL' : 'COPY SQL'}
          </button>
        </div>

        <pre className="mt-2 max-h-48 overflow-auto rounded-xl border border-[#232736] bg-[#090A0F] p-3 font-mono-num text-[10px] text-slate-300">
          {activeSql}
        </pre>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRetrySync}
            className="brutal-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#CCFF00] bg-[#CCFF00] py-2.5 font-display text-xs font-bold uppercase text-[#090A0F]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Cloud Sync
          </button>
          <button
            type="button"
            onClick={onSwitchLocal}
            className="rounded-xl border border-[#232736] bg-[#12141D] px-4 py-2.5 font-mono-num text-xs font-bold text-slate-300 hover:text-white"
          >
            Use Local Mode
          </button>
        </div>
      </div>
    </div>
  );
}
