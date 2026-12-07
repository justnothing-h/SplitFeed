import { supabase } from './supabaseClient.js';

/**
 * Subscribe to Supabase Realtime Postgres changes across:
 * - expenses
 * - expense_splits
 * - expense_audit_logs
 * - expense_notifications (filtered to currentUserId)
 * - friends
 */
export function subscribeToOutlaysRealtime(
  currentUserId,
  { onLedgerChange, onNewNotification }
) {
  if (!supabase || !currentUserId) return () => {};

  const channel = supabase
    .channel(`outlays-live-${currentUserId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'expenses' },
      (payload) => {
        const expId = payload.new?.id || payload.old?.id || null;
        const actorId = payload.new?.created_by || null;
        onLedgerChange?.({
          table: 'expenses',
          eventType: payload.eventType,
          expenseId: expId,
          isRemote: actorId ? actorId !== currentUserId : true,
        });
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'expense_splits' },
      (payload) => {
        const expId = payload.new?.expense_id || payload.old?.expense_id || null;
        onLedgerChange?.({
          table: 'expense_splits',
          eventType: payload.eventType,
          expenseId: expId,
          isRemote: true,
        });
      }
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'expense_audit_logs' },
      (payload) => {
        const row = payload.new;
        if (!row) return;
        onLedgerChange?.({
          table: 'expense_audit_logs',
          eventType: 'INSERT',
          expenseId: row.expense_id || row.expense_snapshot_id,
          isRemote: row.actor_user_id !== currentUserId,
          auditLog: row,
        });
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'expense_notifications',
        filter: `recipient_user_id=eq.${currentUserId}`,
      },
      (payload) => {
        if (payload.new) {
          onNewNotification?.(payload.new);
        }
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'friends' },
      (payload) => {
        onLedgerChange?.({
          table: 'friends',
          eventType: payload.eventType,
          friendId: payload.new?.id || payload.old?.id || null,
          isRemote: true,
        });
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'settlement_requests' },
      (payload) => {
        const actorId = payload.new?.initiator_user_id || null;
        onLedgerChange?.({
          table: 'settlement_requests',
          eventType: payload.eventType,
          requestId: payload.new?.id || payload.old?.id || null,
          isRemote: actorId ? actorId !== currentUserId : true,
        });
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Browser Notification API helpers (Phase 3 Web Push / Desktop Alert Bridge).
 */
export function getBrowserNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestBrowserNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function dispatchBrowserNotification(title, body) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  // Android Chrome requires ServiceWorkerRegistration.showNotification (new Notification throws TypeError)
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg?.showNotification) {
          return reg.showNotification(title, {
            body,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            tag: 'outlays-live-alert',
          });
        }
        return undefined;
      })
      .catch(() => {
        try {
          new window.Notification(title, {
            body,
            icon: '/icon-192.png',
            tag: 'outlays-live-alert',
          });
        } catch {
          // Ignore unsupported contexts
        }
      });
    return;
  }

  try {
    new window.Notification(title, {
      body,
      icon: '/icon-192.png',
      tag: 'outlays-live-alert',
    });
  } catch {
    // Ignore browser contexts where Notification constructor is restricted
  }
}
