import React from 'react';
import { Bell, BellRing, CheckCheck, X, Smartphone, ShieldAlert } from 'lucide-react';
import { formatRupees } from '../engine/ledger.js';

/**
 * In-App Notification Center + Browser Web Notification Bridge (Phase 3)
 */
export function NotificationCenterModal({
  isOpen,
  onClose,
  notifications,
  unreadCount,
  onMarkAllRead,
  onMarkOneRead,
  browserPermission,
  onEnableBrowserAlerts,
}) {
  if (!isOpen) return null;

  const formatRelTime = (ts) => {
    if (!ts) return 'just now';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[#232736] bg-[#0B0C12] shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232736] bg-[#12141D] px-4 py-3">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#00F0FF]" />
            <div>
              <span className="font-mono-num text-[9.5px] font-bold uppercase tracking-wider text-[#00F0FF]">
                LIVE FRIEND ALERTS
              </span>
              <h2 className="font-display text-base font-bold text-white">
                Notification Center {unreadCount > 0 ? `(${unreadCount})` : ''}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-lg border border-[#232736] bg-[#090A0F] px-2.5 py-1 font-mono-num text-[10px] font-bold text-[#CCFF00] hover:border-[#CCFF00]"
              >
                <CheckCheck className="h-3 w-3" />
                <span>READ ALL</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#232736] bg-[#090A0F] p-1.5 text-slate-400 hover:text-white"
              aria-label="Close notifications"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Browser Push / Native Alert Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#232736] bg-[#0E1017] px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Smartphone className="h-3.5 w-3.5 text-[#8B5CF6]" />
            <span>
              Browser Alerts:{' '}
              <strong
                className={
                  browserPermission === 'granted'
                    ? 'text-[#CCFF00]'
                    : browserPermission === 'denied'
                      ? 'text-[#FF3366]'
                      : 'text-slate-200'
                }
              >
                {browserPermission === 'granted'
                  ? 'ACTIVE'
                  : browserPermission === 'denied'
                    ? 'BLOCKED'
                    : browserPermission === 'unsupported'
                      ? 'UNSUPPORTED'
                      : 'OFF'}
              </strong>
            </span>
          </div>

          {browserPermission === 'default' && (
            <button
              type="button"
              onClick={onEnableBrowserAlerts}
              className="rounded-lg border border-[#00F0FF] bg-[#00F0FF]/15 px-2.5 py-1 font-mono-num text-[10px] font-bold text-[#00F0FF] hover:bg-[#00F0FF]/25"
            >
              ENABLE PUSH
            </button>
          )}
        </div>

        {/* Notification List */}
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {notifications.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#232736] p-8 text-center">
              <Bell className="mx-auto h-6 w-6 text-slate-600" />
              <p className="mt-2 font-pixel text-xs text-slate-300">ALL CAUGHT UP</p>
              <p className="mt-1 text-xs text-slate-500">
                Every split addition, edit, deletion, or settlement by friends appears here live.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const badgeColor =
                n.action === 'edited'
                  ? 'border-[#FACC15]/50 bg-[#FACC15]/10 text-[#FACC15]'
                  : n.action === 'deleted'
                    ? 'border-[#FF3366]/50 bg-[#FF3366]/10 text-[#FF3366]'
                    : n.action === 'settled'
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/10 text-[#00F0FF]'
                      : 'border-[#CCFF00]/50 bg-[#CCFF00]/10 text-[#CCFF00]';

              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onMarkOneRead(n.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                    n.isRead
                      ? 'border-[#1E2230] bg-[#12141D]/60 opacity-75'
                      : 'border-[#00F0FF]/50 bg-[#12141D] shadow-[2px_2px_0px_#00F0FF]'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono-num text-[10px] font-bold uppercase ${badgeColor}`}
                  >
                    {n.action === 'edited' ? (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    ) : (
                      n.action.slice(0, 3)
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono-num text-[10px] font-bold uppercase text-white">
                        {n.title}
                      </span>
                      <span className="shrink-0 font-mono-num text-[9.5px] text-slate-500">
                        {formatRelTime(n.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-snug text-slate-300">{n.message}</p>
                    {n.amountPaise > 0 && (
                      <span className="mt-1 inline-block rounded bg-[#090A0F] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#CCFF00]">
                        {formatRupees(n.amountPaise)}
                      </span>
                    )}
                  </div>

                  {!n.isRead && (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#00F0FF]" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
