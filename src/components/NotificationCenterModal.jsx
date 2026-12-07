import React from 'react';
import { Bell, BellRing, CheckCheck, X } from 'lucide-react';
import { formatRupees } from '../engine/ledger.js';

/**
 * Monochrome Notification Center Modal for Outlays.
 */
export function NotificationCenterModal({
  isOpen,
  onClose,
  notifications,
  unreadCount,
  onMarkAllRead,
  onMarkOneRead,
  browserPermission,
  pushSupportState = 'supported',
  pushSubscribed = false,
  onEnableBrowserAlerts,
  onSendTestPush = null,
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] border border-white/10 bg-[#0A0A0D] shadow-2xl sm:rounded-[24px]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <h2 className="font-display text-lg font-bold text-white">
            Activity {unreadCount > 0 ? `(${unreadCount})` : ''}
          </h2>

          <div className="flex items-center gap-2">
            {pushSupportState !== 'ios-install-required' &&
              browserPermission !== 'denied' &&
              browserPermission !== 'unsupported' &&
              !pushSubscribed && (
                <button
                  type="button"
                  onClick={onEnableBrowserAlerts}
                  className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-white hover:bg-white/[0.12]"
                >
                  <BellRing className="h-3 w-3" />
                  <span>Enable push</span>
                </button>
              )}
            {pushSubscribed && onSendTestPush && (
              <button
                type="button"
                onClick={onSendTestPush}
                className="inline-flex items-center gap-1 rounded-full border border-[#4ADE80]/30 bg-[#4ADE80]/10 px-3 py-1 text-xs font-medium text-[#4ADE80] hover:bg-[#4ADE80]/20"
              >
                <BellRing className="h-3 w-3" />
                <span>Test push</span>
              </button>
            )}
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-black hover:opacity-90"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Mark read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Close activity"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {pushSupportState === 'ios-install-required' && (
            <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200">
              On iPhone/iPad: tap <strong>Share → Add to Home Screen</strong>, then open Outlays from your Home Screen to receive push notifications.
            </div>
          )}
          {browserPermission === 'denied' && (
            <div className="rounded-2xl border border-white/10 bg-[#141518] px-3.5 py-2.5 text-xs text-zinc-400">
              Device notifications are blocked in browser settings for outlays.in.
            </div>
          )}
          {notifications.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center">
              <Bell className="mx-auto h-6 w-6 text-zinc-600" />
              <p className="mt-2.5 text-sm font-semibold text-zinc-200">All caught up</p>
              <p className="mt-1 text-xs text-zinc-500">
                Verification requests and settlements appear here.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onMarkOneRead(n.id)}
                className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                  n.isRead
                    ? 'border-white/[0.06] bg-[#0F0F13] opacity-70'
                    : 'border-white/20 bg-[#141418]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-white" />}
                    <span className="truncate text-sm font-semibold text-white">{n.title}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">{n.message}</p>
                </div>

                <div className="shrink-0 text-right">
                  {n.amountPaise > 0 && (
                    <span className="block font-mono-num text-sm font-semibold text-white">
                      {formatRupees(n.amountPaise)}
                    </span>
                  )}
                  <span className="mt-0.5 block font-mono-num text-[11px] text-zinc-500">
                    {formatRelTime(n.createdAt)}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
