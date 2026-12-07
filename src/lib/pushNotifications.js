import { supabase } from './supabaseClient.js';

const ENV_VAPID_PUBLIC_KEY = import.meta.env?.VITE_VAPID_PUBLIC_KEY || '';
let cachedVapidPublicKey = ENV_VAPID_PUBLIC_KEY;

export function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1)
  );
}

export function isAndroidDevice() {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
  );
}

export function detectDevicePlatform() {
  if (isIosDevice()) return 'ios';
  if (isAndroidDevice()) return 'android';
  return 'desktop';
}

/**
 * Determine device push capability:
 * - 'unsupported'
 * - 'ios-install-required' (Safari iOS tab before Add to Home Screen)
 * - 'denied'
 * - 'browser-only' (no PushManager, fallback Notification API)
 * - 'supported'
 */
export function getPushSupportState() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (window.Notification.permission === 'denied') {
    return 'denied';
  }
  if (isIosDevice() && !isStandalonePwa() && !('PushManager' in window)) {
    return 'ios-install-required';
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'browser-only';
  }
  return 'supported';
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function resolveVapidPublicKey() {
  if (cachedVapidPublicKey) return cachedVapidPublicKey;
  if (!supabase) return '';
  try {
    const { data, error } = await supabase.functions.invoke('send-push-notification', {
      body: { action: 'public-key' },
    });
    if (!error && data?.publicKey) {
      cachedVapidPublicKey = String(data.publicKey).trim();
      return cachedVapidPublicKey;
    }
  } catch {
    // Ignore when edge function is not yet deployed
  }
  return '';
}

async function savePushSubscriptionToSupabase(userId, subscription) {
  if (!supabase || !userId || !subscription) return false;
  const json = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
  const endpoint = json?.endpoint || subscription.endpoint;
  const p256dh = json?.keys?.p256dh;
  const auth = json?.keys?.auth;
  if (!endpoint || !p256dh || !auth) return false;

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      platform: detectDevicePlatform(),
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 240) : '',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );
  if (error) throw error;
  return true;
}

/**
 * Ask user permission (must run inside a click handler for iOS Safari PWA),
 * register SW PushManager subscription, and save keys to Supabase.
 */
export async function enableDevicePushNotifications(userId) {
  const support = getPushSupportState();
  if (support === 'ios-install-required') {
    return {
      ok: false,
      state: 'ios-install-required',
      permission: typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'default',
      reason: 'On iPhone/iPad: tap Share → Add to Home Screen, then open Outlays from your Home Screen to enable push notifications.',
    };
  }
  if (support === 'unsupported' || support === 'denied') {
    return {
      ok: false,
      state: support,
      permission: support === 'denied' ? 'denied' : 'unsupported',
      reason:
        support === 'denied'
          ? 'Notifications are blocked in your browser/device settings for outlays.in.'
          : 'This browser does not support Web Notifications.',
    };
  }

  let permission = window.Notification.permission;
  if (permission === 'default') {
    try {
      permission = await window.Notification.requestPermission();
    } catch {
      permission = 'denied';
    }
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      state: permission === 'denied' ? 'denied' : 'default',
      permission,
      reason: 'Notification permission was not granted.',
    };
  }

  if (support === 'browser-only') {
    return {
      ok: true,
      subscribed: false,
      state: 'browser-only',
      permission,
    };
  }

  try {
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();

    if (!subscription) {
      const publicKey = await resolveVapidPublicKey();
      if (!publicKey) {
        return {
          ok: true,
          subscribed: false,
          state: 'missing-vapid',
          permission,
          reason: 'Browser alerts enabled, but server VAPID push keys are not configured yet.',
        };
      }
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    if (userId) {
      await savePushSubscriptionToSupabase(userId, subscription);
    }

    return {
      ok: true,
      subscribed: true,
      state: 'subscribed',
      permission,
    };
  } catch (err) {
    return {
      ok: true,
      subscribed: false,
      state: 'browser-only',
      permission,
      reason: err?.message || 'Push registration failed; local alerts remain active.',
    };
  }
}

/**
 * Quietly sync an already-granted device subscription on login so endpoints stay fresh.
 */
export async function syncExistingPushSubscription(userId) {
  if (!supabase || !userId) return false;
  if (getPushSupportState() !== 'supported') return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const publicKey = await resolveVapidPublicKey();
      if (!publicKey) return false;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    await savePushSubscriptionToSupabase(userId, sub);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove current device push subscription when signing out.
 */
export async function unsubscribePushOnDevice(userId) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager?.getSubscription();
    if (sub) {
      if (supabase && userId) {
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', sub.endpoint);
      }
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // Non-blocking on sign-out
  }
}

/**
 * Ask the Supabase Edge Function to deliver Web Push notifications to counterparty Android/iOS devices.
 */
export async function triggerPushDispatch({ expenseId = null, testSelf = false } = {}) {
  if (!supabase) return { sent: 0 };
  try {
    const { data, error } = await supabase.functions.invoke('send-push-notification', {
      body: { expenseId, testSelf },
    });
    if (error) return { sent: 0, error: error.message };
    return data || { sent: 0 };
  } catch (err) {
    return { sent: 0, error: err?.message || 'Push dispatch failed' };
  }
}
