import React, { useState, useEffect } from 'react';
import { Database, Copy, Check, RefreshCw, X } from 'lucide-react';
import schemaSql from '../../supabase/schema.sql?raw';
import phase3Sql from '../../supabase/phase3_realtime_audit.sql?raw';
import phase5Sql from '../../supabase/phase5_two_step_settlement.sql?raw';
import phase6Sql from '../../supabase/phase6_immutable_outlays.sql?raw';
import phase7Sql from '../../supabase/phase7_outlays_v3.sql?raw';
import phase8Sql from '../../supabase/phase8_push_and_settlement_sync.sql?raw';

/**
 * Shown in Outlays if Supabase tables or RPCs haven't been created yet.
 */
export function SqlSetupModal({
  isOpen,
  initialTab = 'phase7',
  onClose,
  onRetrySync,
}) {
  const [copied, setCopied] = useState(false);
  const [activeSqlTab, setActiveSqlTab] = useState(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveSqlTab(initialTab);
      setCopied(false);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const activeSql =
    activeSqlTab === 'phase8'
      ? phase8Sql
      : activeSqlTab === 'phase7'
        ? phase7Sql
        : activeSqlTab === 'phase6'
          ? phase6Sql
          : activeSqlTab === 'phase5'
            ? phase5Sql
            : activeSqlTab === 'phase3'
              ? phase3Sql
              : schemaSql;

  const activeFilename =
    activeSqlTab === 'phase8'
      ? 'supabase/phase8_push_and_settlement_sync.sql'
      : activeSqlTab === 'phase7'
        ? 'supabase/phase7_outlays_v3.sql'
        : activeSqlTab === 'phase6'
          ? 'supabase/phase6_immutable_outlays.sql'
          : activeSqlTab === 'phase5'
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
      <div className="brutal-card max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-white" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Outlays Database Setup
              </h2>
              <p className="text-xs text-zinc-400">Run in Supabase SQL Editor</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-6 gap-1 rounded-xl bg-black p-1">
          {[
            { id: 'phase8', label: 'Push' },
            { id: 'phase7', label: 'Splits' },
            { id: 'phase6', label: 'Lock' },
            { id: 'phase5', label: '2-Step' },
            { id: 'phase3', label: 'Realtime' },
            { id: 'phase2', label: 'Base' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveSqlTab(tab.id);
                setCopied(false);
              }}
              className={`rounded-lg py-2 font-mono-num text-[11px] font-semibold ${
                activeSqlTab === tab.id ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between">
          <span className="font-mono-num text-xs text-zinc-400">{activeFilename}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 font-mono-num text-xs font-bold text-black"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy SQL'}
          </button>
        </div>

        <pre className="mt-2 max-h-48 overflow-auto rounded-xl border border-white/10 bg-black p-3 font-mono-num text-xs text-zinc-300">
          {activeSql}
        </pre>

        <button
          type="button"
          onClick={onRetrySync}
          className="brutal-btn mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 font-display text-sm font-bold text-black"
        >
          <RefreshCw className="h-4 w-4" />
          Sync Outlays
        </button>
      </div>
    </div>
  );
}
