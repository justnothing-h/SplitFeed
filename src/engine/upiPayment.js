/**
 * SplitFeed UPI Payment Integration & Verification Engine
 *
 * Security invariants:
 * - Strict integer-paise amount & VPA validation before URI or QR generation.
 * - Unique transaction reference (`tr`) per attempt with no duplicate/unsupported parameters.
 * - Never auto-confirms `SUCCESS` on QR scan, deep-link open, UI click, or screenshot.
 * - Separates PENDING, SUCCESS (server-verified only), FAILED, and DEMO_PAYMENT states.
 * - Never handles, stores, or logs UPI PINs, OTPs, MPINs, or sensitive credentials.
 */

export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  DEMO_PAYMENT: 'DEMO_PAYMENT',
});

export const SUPPORTED_UPI_APPS = Object.freeze([
  { id: 'phonepe', label: 'PhonePe', scheme: 'phonepe://pay' },
  { id: 'gpay', label: 'Google Pay', scheme: 'tez://upi/pay' },
  { id: 'paytm', label: 'Paytm', scheme: 'paytmmp://pay' },
  { id: 'bhim', label: 'BHIM', scheme: 'bhim://upi/pay' },
  { id: 'generic', label: 'Any UPI App', scheme: 'upi://pay' },
]);

const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/;
const TX_REF_REGEX = /^[A-Za-z0-9]{4,35}$/;
const MAX_UPI_PAISE = 10_000_000; // ₹1,00,000 integer paise ceiling

let refSequenceCounter = 0;

/**
 * Validate standard Indian UPI VPA format (e.g. name@okaxis, 9811042108@ybl).
 */
export function isValidUpiId(upiId) {
  const clean = String(upiId || '').trim();
  if (!UPI_VPA_REGEX.test(clean)) return false;
  const [local, domain] = clean.split('@');
  if (!local || !domain) return false;
  if (clean.includes('..') || domain.startsWith('.') || domain.endsWith('.')) return false;
  if (local.startsWith('.') || local.endsWith('.')) return false;
  return true;
}

/**
 * Generate a unique NPCI-safe alphanumeric transaction reference (`tr`, max 35 chars).
 */
export function generateTransactionRef(prefix = 'SF') {
  const cleanPrefix = String(prefix || 'SF')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'SF';

  const timePart = Date.now().toString(36).toUpperCase();
  refSequenceCounter = (refSequenceCounter + 1) % 1679616; // 36^4
  const seqPart = refSequenceCounter.toString(36).toUpperCase().padStart(4, '0');

  let randPart = '';
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(4);
      globalThis.crypto.getRandomValues(bytes);
      randPart = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    }
  } catch {
    // Fallback below
  }
  if (!randPart) {
    randPart = Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0')
      .toUpperCase();
  }

  return `${cleanPrefix}${timePart}${seqPart}${randPart}`.slice(0, 35);
}

/**
 * Strip unsafe delimiter/control characters from payee names & notes cleanly.
 * Decodes single-encoded URI components first if already percent-encoded so we never double-encode (%2520).
 */
export function sanitizeUpiText(value, maxLen = 48, fallback = '') {
  let raw = String(value || '');
  try {
    if (/%[0-9A-Fa-f]{2}/.test(raw)) {
      raw = decodeURIComponent(raw);
    }
  } catch {
    // Keep original text if partial/non-URI percent sign exists
  }
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`"&=?#%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || fallback;
  return base.slice(0, maxLen).trim();
}

/**
 * Mask VPA for safe client diagnostic logging (e.g., "harshit@okaxis" -> "ha***it@okaxis").
 */
export function maskUpiId(upiId) {
  const clean = String(upiId || '').trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = clean.slice(0, atIndex);
  const handle = clean.slice(atIndex);
  if (local.length <= 2) return `${local[0]}*${handle}`;
  if (local.length <= 4) return `${local[0]}**${local[local.length - 1]}${handle}`;
  return `${local.slice(0, 2)}***${local.slice(-2)}${handle}`;
}

/**
 * Mask sensitive payee VPA (`pa`) inside any UPI URI before logging or displaying diagnostics.
 */
export function maskUpiUriForLogs(uri) {
  if (!uri) return '';
  return String(uri).replace(/(pa=)([^&]+)/i, (_, prefix, rawVal) => {
    try {
      const decoded = decodeURIComponent(rawVal);
      return `${prefix}${encodeURIComponent(maskUpiId(decoded))}`;
    } catch {
      return `${prefix}***`;
    }
  });
}

/**
 * Build a clean standard `upi://pay?...` deep link with unique `tr` and strict validation.
 * - With Amount (`includeAmount = true`): requires positive integer `amountPaise` and includes `am`.
 * - VPA Only (`includeAmount = false`): omits `am` completely and does NOT require a valid amount.
 * Does NOT fabricate merchant-only params (`mc`, `sign`, `orgid`).
 */
export function buildUpiDeepLink({
  upiId,
  payeeName,
  amountPaise,
  note,
  txRef,
  includeAmount = true,
}) {
  const cleanVpa = String(upiId || '').trim();
  if (!isValidUpiId(cleanVpa)) return '';

  if (includeAmount) {
    if (
      !Number.isFinite(amountPaise) ||
      !Number.isInteger(amountPaise) ||
      amountPaise <= 0 ||
      amountPaise > MAX_UPI_PAISE
    ) {
      return '';
    }
  }

  const safeRef = TX_REF_REGEX.test(String(txRef || '').trim())
    ? String(txRef).trim()
    : generateTransactionRef('SF');

  const cleanName = sanitizeUpiText(payeeName, 48, 'SplitFeed Friend');
  const cleanNote = sanitizeUpiText(note, 64, 'SplitFeed Settlement');

  const parts = [
    `pa=${encodeURIComponent(cleanVpa)}`,
    `pn=${encodeURIComponent(cleanName)}`,
    `tr=${encodeURIComponent(safeRef)}`,
  ];

  if (includeAmount) {
    parts.push(`am=${(amountPaise / 100).toFixed(2)}`);
  }

  parts.push('cu=INR');
  parts.push(`tn=${encodeURIComponent(cleanNote)}`);

  return `upi://pay?${parts.join('&')}`;
}

/**
 * Resolve both Dynamic (`With Amount`) and Static (`VPA Only`) UPI URIs and pick `selectedUri`
 * consistently so VPA Only remains available even when `amountPaise` is empty or invalid.
 */
export function resolveUpiQrSelection({
  upiId,
  payeeName,
  amountPaise,
  note,
  txRef,
  includeAmountInQr = true,
}) {
  const dynamicUri = buildUpiDeepLink({
    upiId,
    payeeName,
    amountPaise,
    note,
    txRef,
    includeAmount: true,
  });

  const staticUri = buildUpiDeepLink({
    upiId,
    payeeName,
    amountPaise: undefined,
    note,
    txRef,
    includeAmount: false,
  });

  const selectedUri = includeAmountInQr ? dynamicUri : staticUri;

  return {
    dynamicUri,
    staticUri,
    selectedUri,
  };
}

/**
 * Convert a validated standard `upi://pay?...` URI into an app-specific handoff URI
 * (e.g., `phonepe://pay?...`, `tez://upi/pay?...`, `paytmmp://pay?...`).
 */
export function buildUpiAppHandoffUri(appId, standardUpiUri) {
  if (!standardUpiUri || !String(standardUpiUri).startsWith('upi://pay?')) return '';
  const query = String(standardUpiUri).slice('upi://pay?'.length);
  const app = SUPPORTED_UPI_APPS.find((item) => item.id === appId);
  const scheme = app ? app.scheme : 'upi://pay';
  return `${scheme}?${query}`;
}

/**
 * Parse a UPI URI and detect duplicate or malformed query parameters.
 */
export function parseUpiUri(uri) {
  const raw = String(uri || '').trim();
  const qIdx = raw.indexOf('?');
  if (qIdx === -1) {
    return { valid: false, scheme: '', params: {}, duplicates: [], raw };
  }
  const scheme = raw.slice(0, qIdx);
  const query = raw.slice(qIdx + 1);
  if (!query || query.includes('#')) {
    return { valid: false, scheme, params: {}, duplicates: [], raw };
  }

  const params = {};
  const duplicates = [];

  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) {
      return { valid: false, scheme, params, duplicates, raw };
    }
    const key = pair.slice(0, eqIdx).toLowerCase();
    const rawVal = pair.slice(eqIdx + 1);
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      duplicates.push(key);
    }
    try {
      params[key] = decodeURIComponent(rawVal);
    } catch {
      return { valid: false, scheme, params, duplicates, raw };
    }
  }

  return {
    valid: duplicates.length === 0,
    scheme,
    params,
    duplicates,
    raw,
  };
}

/**
 * Validate QR payload strictly matches the generated UPI URI (no tampering, missing `pa`, or duplicate keys).
 */
export function validateQrPayload(qrPayload, expectedUri) {
  if (!qrPayload || !expectedUri) {
    return { valid: false, reason: 'QR payload or expected UPI URI is empty.', params: {} };
  }
  if (String(qrPayload) !== String(expectedUri)) {
    return {
      valid: false,
      reason: 'QR payload mismatch against generated UPI URI.',
      params: {},
    };
  }

  const parsed = parseUpiUri(qrPayload);
  if (!parsed.valid || parsed.scheme !== 'upi://pay') {
    return {
      valid: false,
      reason:
        parsed.duplicates.length > 0
          ? `Duplicate UPI query parameters: ${parsed.duplicates.join(', ')}`
          : 'Malformed UPI scheme or query string.',
      params: parsed.params,
    };
  }

  if (!isValidUpiId(parsed.params.pa)) {
    return { valid: false, reason: 'QR payload contains an invalid VPA (pa).', params: parsed.params };
  }
  if (parsed.params.cu !== 'INR') {
    return { valid: false, reason: 'QR currency parameter (cu) must be INR.', params: parsed.params };
  }
  if (parsed.params.am !== undefined) {
    const num = Number(parsed.params.am);
    if (!Number.isFinite(num) || num <= 0 || !/^\d+\.\d{2}$/.test(parsed.params.am)) {
      return {
        valid: false,
        reason: 'QR amount (am) must be formatted cleanly to 2 decimal places.',
        params: parsed.params,
      };
    }
  }
  if (!TX_REF_REGEX.test(parsed.params.tr || '')) {
    return {
      valid: false,
      reason: 'Missing or invalid transaction reference (tr).',
      params: parsed.params,
    };
  }

  return { valid: true, reason: '', params: parsed.params };
}

/**
 * Decode mixed QRCode segments (`Byte` Uint8Array, `Alphanumeric` / `Numeric` strings) cleanly.
 */
export function decodeQrSegmentsText(qrObj) {
  if (!qrObj?.segments?.length) return '';
  const decoder = new TextDecoder();
  return qrObj.segments
    .map((seg) => {
      if (typeof seg?.data === 'string') return seg.data;
      if (seg?.data instanceof Uint8Array) return decoder.decode(seg.data);
      if (Array.isArray(seg?.data) || ArrayBuffer.isView(seg?.data)) {
        return decoder.decode(new Uint8Array(seg.data.buffer || seg.data));
      }
      return '';
    })
    .join('');
}

const SENSITIVE_LOG_KEY_REGEX = /(pin|otp|mpin|cvv|password|secret|token|card)/i;

/**
 * Create a privacy-safe diagnostic log record (redacts PIN/OTP keys and masks VPAs).
 */
export function createUpiDiagnosticEntry({
  stage,
  status = PAYMENT_STATUS.PENDING,
  txRef = '',
  upiId = '',
  uri = '',
  appId = '',
  qrValid = null,
  message = '',
  reason = '',
  extra = null,
}) {
  const safeExtra = {};
  if (extra && typeof extra === 'object') {
    for (const [k, v] of Object.entries(extra)) {
      if (SENSITIVE_LOG_KEY_REGEX.test(k)) {
        safeExtra[k] = '[REDACTED]';
      } else {
        safeExtra[k] = v;
      }
    }
  }

  return {
    id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    stage,
    status,
    txRef: txRef || null,
    maskedVpa: upiId ? maskUpiId(upiId) : null,
    maskedUri: uri ? maskUpiUriForLogs(uri) : null,
    appId: appId || null,
    qrValid,
    message,
    reason: reason || null,
    ...safeExtra,
  };
}

/**
 * Trigger explicit user-initiated UPI app handoff.
 * - Never runs automatically on mount.
 * - Never assumes payment succeeded after launching the app.
 * - Detects when the page stays visible after timeout so desktop/missing-app fallbacks trigger cleanly.
 */
export function initiateUpiHandoff({
  appId = 'phonepe',
  standardUri,
  onOpenUri,
  onUnavailable,
  timeoutMs = 1500,
}) {
  if (!standardUri) {
    return {
      launched: false,
      status: PAYMENT_STATUS.FAILED,
      handoffUri: '',
      reason: 'Cannot launch UPI app: missing valid UPI URI.',
    };
  }

  const handoffUri = buildUpiAppHandoffUri(appId, standardUri);
  if (!handoffUri) {
    return {
      launched: false,
      status: PAYMENT_STATUS.FAILED,
      handoffUri: '',
      reason: 'Could not construct app-specific handoff URI.',
    };
  }

  let cleanup = () => {};

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    let appOpened = false;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        appOpened = true;
      }
    };
    const onBlur = () => {
      appOpened = true;
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onBlur);
    window.addEventListener('blur', onBlur);

    const timer = window.setTimeout(() => {
      cleanup();
      if (!appOpened) {
        onUnavailable?.({
          appId,
          handoffUri,
          reason:
            'No installed UPI app handled the intent. Use Copy UPI ID to pay directly inside PhonePe/GPay, or scan on mobile.',
        });
      }
    }, timeoutMs);

    cleanup = () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onBlur);
      window.removeEventListener('blur', onBlur);
    };
  }

  try {
    if (onOpenUri) {
      onOpenUri(handoffUri);
    } else if (typeof window !== 'undefined') {
      window.location.assign(handoffUri);
    }
  } catch {
    cleanup();
    return {
      launched: false,
      status: PAYMENT_STATUS.FAILED,
      handoffUri,
      reason: 'Browser blocked UPI intent launch.',
      cancelMonitor: cleanup,
    };
  }

  return {
    launched: true,
    status: PAYMENT_STATUS.PENDING,
    handoffUri,
    reason: '',
    cancelMonitor: cleanup,
  };
}

/**
 * Verify payment status strictly via a server/provider endpoint or explicit demo simulator.
 *
 * Security rule:
 * - Client callbacks, QR scans, deep-link openings, and uploaded screenshots can NEVER mark SUCCESS.
 * - Real SUCCESS requires `verified === true`, `status === 'SUCCESS'`, matching `txRef`, and exact `amountPaise`.
 */
export async function verifyPaymentStatus({
  txRef,
  expectedPaise,
  upiId,
  verifyUrl = '',
  verifierFn = null,
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  isDemoMode = false,
  simulateDemo = false,
}) {
  if (!TX_REF_REGEX.test(String(txRef || ''))) {
    return {
      status: PAYMENT_STATUS.FAILED,
      verified: false,
      txRef: txRef || '',
      utr: '',
      reason: 'Invalid transaction reference.',
    };
  }

  if (!Number.isInteger(expectedPaise) || expectedPaise <= 0) {
    return {
      status: PAYMENT_STATUS.FAILED,
      verified: false,
      txRef,
      utr: '',
      reason: 'Invalid integer paise amount.',
    };
  }

  // Explicitly simulated demo payment only when in non-production demo mode
  if (simulateDemo) {
    if (!isDemoMode) {
      return {
        status: PAYMENT_STATUS.PENDING,
        verified: false,
        txRef,
        utr: '',
        reason: 'Demo payment confirmation is only permitted in offline Demo Mode.',
      };
    }
    return {
      status: PAYMENT_STATUS.DEMO_PAYMENT,
      verified: false,
      isDemo: true,
      txRef,
      utr: `DEMO${txRef.slice(-6)}`,
      reason: 'Simulated offline demo payment (not verified with a live bank or PSP).',
    };
  }

  // Server-side / PSP verification path (injected verifierFn or HTTP endpoint)
  if (typeof verifierFn === 'function') {
    const res = await verifierFn({
      txRef,
      expectedPaise,
      maskedVpa: maskUpiId(upiId),
    });
    return normalizeServerVerificationResponse(res, { txRef, expectedPaise });
  }

  if (verifyUrl && fetchImpl) {
    try {
      const response = await fetchImpl(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          txRef,
          expectedPaise,
          maskedVpa: maskUpiId(upiId),
        }),
      });
      if (!response.ok) {
        return {
          status: PAYMENT_STATUS.PENDING,
          verified: false,
          txRef,
          utr: '',
          reason: `Verification service returned HTTP ${response.status}. Still pending.`,
        };
      }
      const data = await response.json();
      return normalizeServerVerificationResponse(data, { txRef, expectedPaise });
    } catch (err) {
      return {
        status: PAYMENT_STATUS.PENDING,
        verified: false,
        txRef,
        utr: '',
        reason: err?.message || 'Unable to reach server verification endpoint.',
      };
    }
  }

  // No trusted PSP server endpoint configured: remain strictly PENDING (never spoof SUCCESS)
  return {
    status: PAYMENT_STATUS.PENDING,
    verified: false,
    txRef,
    utr: '',
    reason:
      'No server-side PSP verification endpoint configured (VITE_PAYMENT_VERIFY_URL). Real-time bank SUCCESS confirmation requires PhonePe/Razorpay/Cashfree Merchant onboarding + webhook verification.',
  };
}

function normalizeServerVerificationResponse(data, { txRef, expectedPaise }) {
  if (!data || typeof data !== 'object') {
    return {
      status: PAYMENT_STATUS.PENDING,
      verified: false,
      txRef,
      utr: '',
      reason: 'Empty verification response from provider.',
    };
  }

  if (data.status === PAYMENT_STATUS.FAILED) {
    return {
      status: PAYMENT_STATUS.FAILED,
      verified: false,
      txRef,
      utr: data.utr || '',
      reason: data.reason || 'Transaction declined by PSP, NPCI, or issuing bank.',
    };
  }

  if (
    data.verified === true &&
    data.status === PAYMENT_STATUS.SUCCESS &&
    Number(data.amountPaise) === expectedPaise &&
    String(data.txRef || '') === txRef
  ) {
    return {
      status: PAYMENT_STATUS.SUCCESS,
      verified: true,
      txRef,
      utr: String(data.utr || '').trim(),
      reason: '',
    };
  }

  return {
    status: PAYMENT_STATUS.PENDING,
    verified: false,
    txRef,
    utr: '',
    reason: data.reason || 'Awaiting server-side PSP webhook confirmation.',
  };
}

/**
 * Poll a trusted verification source while QR payment is awaiting completion.
 * Automatically resolves/fires `onVerifiedSuccess` ONLY when the server reports
 * `status === 'SUCCESS'` and `verified === true`. Stops cleanly on FAILED or cancel.
 */
export function startPaymentStatusPolling({
  txRef,
  expectedPaise,
  upiId,
  verifyUrl = '',
  verifierFn = null,
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  isDemoMode = false,
  intervalMs = 4000,
  maxAttempts = 45,
  onStatusChange,
  onVerifiedSuccess,
  onFailed,
}) {
  if (!verifierFn && !verifyUrl) {
    return {
      active: false,
      stop: () => {},
      reason: 'No server verification endpoint configured (VITE_PAYMENT_VERIFY_URL).',
    };
  }

  let stopped = false;
  let attempts = 0;
  let timerId = null;

  const stop = () => {
    stopped = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const tick = async () => {
    if (stopped) return;
    attempts += 1;

    const result = await verifyPaymentStatus({
      txRef,
      expectedPaise,
      upiId,
      verifyUrl,
      verifierFn,
      fetchImpl,
      isDemoMode,
      simulateDemo: false,
    });

    if (stopped) return;
    onStatusChange?.(result);

    if (result.status === PAYMENT_STATUS.SUCCESS && result.verified === true) {
      stop();
      onVerifiedSuccess?.(result);
      return;
    }

    if (result.status === PAYMENT_STATUS.FAILED) {
      stop();
      onFailed?.(result);
      return;
    }

    if (attempts >= maxAttempts) {
      stop();
      return;
    }

    timerId = setTimeout(tick, intervalMs);
  };

  timerId = setTimeout(tick, intervalMs);

  return {
    active: true,
    stop,
    reason: '',
  };
}
