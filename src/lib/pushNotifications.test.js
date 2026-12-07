import { describe, it, expect } from 'vitest';
import { urlBase64ToUint8Array, getPushSupportState } from './pushNotifications.js';

describe('Outlays Web Push Helpers', () => {
  it('converts URL-safe base64 VAPID public keys into Uint8Array bytes', () => {
    // 65-byte uncompressed P-256 dummy key base64url encoded
    const sample = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
    const bytes = urlBase64ToUint8Array(sample);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(0x04);
  });

  it('returns unsupported safely in non-DOM Node test environment', () => {
    expect(getPushSupportState()).toBe('unsupported');
  });
});
