import { describe, it, expect, vi } from 'vitest';
import QRCode from 'qrcode';
import {
  PAYMENT_STATUS,
  isValidUpiId,
  generateTransactionRef,
  buildUpiDeepLink,
  resolveUpiQrSelection,
  parseUpiUri,
  buildUpiAppHandoffUri,
  validateQrPayload,
  decodeQrSegmentsText,
  maskUpiId,
  maskUpiUriForLogs,
  createUpiDiagnosticEntry,
  initiateUpiHandoff,
  verifyPaymentStatus,
  startPaymentStatusPolling,
} from './upiPayment.js';
import { evaluateSettlementGate } from './analytics.js';
import { computeLedgerSummary } from './ledger.js';

describe('SplitFeed Hardened UPI Payment & Verification Suite (12 Cases)', () => {
  it('1. accepts valid Indian UPI VPAs', () => {
    expect(isValidUpiId('harshit@okaxis')).toBe(true);
    expect(isValidUpiId('9811042108@ybl')).toBe(true);
    expect(isValidUpiId('amit.kumar-01@okhdfcbank')).toBe(true);
  });

  it('2. rejects invalid or malformed UPI VPAs', () => {
    expect(isValidUpiId('')).toBe(false);
    expect(isValidUpiId('no-at-symbol')).toBe(false);
    expect(isValidUpiId('a@okaxis')).toBe(false); // local part < 2 chars
    expect(isValidUpiId('amit..kumar@okaxis')).toBe(false);
    expect(isValidUpiId('.amit@okaxis')).toBe(false);
    expect(isValidUpiId('amit@okaxis.')).toBe(false);
  });

  it('3. enforces strict integer-paise amount validation and rejects bad amounts', () => {
    const valid = buildUpiDeepLink({
      upiId: 'amit@okaxis',
      payeeName: 'Amit',
      amountPaise: 25050,
      txRef: 'SF123456',
    });
    expect(valid).toContain('am=250.50');

    expect(
      buildUpiDeepLink({ upiId: 'amit@okaxis', payeeName: 'Amit', amountPaise: 0 })
    ).toBe('');
    expect(
      buildUpiDeepLink({ upiId: 'amit@okaxis', payeeName: 'Amit', amountPaise: -100 })
    ).toBe('');
    expect(
      buildUpiDeepLink({ upiId: 'amit@okaxis', payeeName: 'Amit', amountPaise: 12.34 })
    ).toBe('');
    expect(
      buildUpiDeepLink({ upiId: 'amit@okaxis', payeeName: 'Amit', amountPaise: 10000001 })
    ).toBe('');
  });

  it('4. validates QR payload against generated UPI URI and catches mismatches/duplicates', () => {
    const uri = buildUpiDeepLink({
      upiId: 'amit@okaxis',
      payeeName: 'Amit Kumar',
      amountPaise: 15000,
      txRef: 'SFTEST9988',
      note: 'Dinner settle',
    });
    expect(validateQrPayload(uri, uri)).toEqual(
      expect.objectContaining({ valid: true, reason: '' })
    );

    // Mismatch against generated URI must fail
    const tampered = uri.replace('150.00', '1500.00');
    expect(validateQrPayload(tampered, uri).valid).toBe(false);

    // Duplicate query parameters must fail
    const duplicated = `${uri}&am=10.00`;
    expect(validateQrPayload(duplicated, duplicated).valid).toBe(false);
  });

  it('5. applies strict percent-encoding without duplicate or malformed params', () => {
    const uri = buildUpiDeepLink({
      upiId: 'amit@okaxis',
      payeeName: 'Amit & Kumar',
      amountPaise: 10000,
      txRef: 'SFREF001',
      note: 'Trip? Cab & Chai',
    });
    expect(uri.startsWith('upi://pay?')).toBe(true);
    expect(uri).toContain('pn=Amit%20Kumar');
    expect(uri).toContain('tn=Trip%20Cab%20Chai');
    expect(uri).not.toContain('+');
    expect(uri).toContain('cu=INR');
    expect(uri).toContain('tr=SFREF001');
  });

  it('6. generates unique alphanumeric transaction references (<= 35 chars)', () => {
    const seen = new Set();
    for (let i = 0; i < 50; i += 1) {
      const ref = generateTransactionRef('SF');
      expect(ref).toMatch(/^[A-Z0-9]{8,35}$/);
      expect(seen.has(ref)).toBe(false);
      seen.add(ref);
    }
  });

  it('7. executes PhonePe handoff in PENDING state (never auto-marks SUCCESS)', () => {
    const uri = buildUpiDeepLink({
      upiId: 'amit@ybl',
      payeeName: 'Amit',
      amountPaise: 5000,
      txRef: 'SFPHONEPE1',
    });
    const opened = [];
    const res = initiateUpiHandoff({
      appId: 'phonepe',
      standardUri: uri,
      onOpenUri: (target) => opened.push(target),
    });

    expect(res.launched).toBe(true);
    expect(res.status).toBe(PAYMENT_STATUS.PENDING);
    expect(res.handoffUri.startsWith('phonepe://pay?')).toBe(true);
    expect(opened).toEqual([res.handoffUri]);
    res.cancelMonitor?.();
  });

  it('8. builds handoffs for GPay, Paytm, BHIM, and generic UPI gracefully', () => {
    const uri = buildUpiDeepLink({
      upiId: 'amit@okicici',
      payeeName: 'Amit',
      amountPaise: 7500,
      txRef: 'SFMULTI01',
    });
    expect(buildUpiAppHandoffUri('gpay', uri).startsWith('tez://upi/pay?')).toBe(true);
    expect(buildUpiAppHandoffUri('paytm', uri).startsWith('paytmmp://pay?')).toBe(true);
    expect(buildUpiAppHandoffUri('bhim', uri).startsWith('bhim://upi/pay?')).toBe(true);
    expect(buildUpiAppHandoffUri('generic', uri).startsWith('upi://pay?')).toBe(true);
    expect(buildUpiAppHandoffUri('phonepe', 'invalid')).toBe('');
  });

  it('9. handles FAILED PSP/security decline responses safely and blocks settlement', async () => {
    const verifyRes = await verifyPaymentStatus({
      txRef: 'SFFAIL01',
      expectedPaise: 12000,
      upiId: 'amit@ybl',
      verifierFn: async () => ({
        txRef: 'SFFAIL01',
        status: PAYMENT_STATUS.FAILED,
        verified: false,
        amountPaise: 12000,
        reason: 'PhonePe risk control: Security Reason decline post-PIN',
      }),
    });

    expect(verifyRes.status).toBe(PAYMENT_STATUS.FAILED);
    expect(verifyRes.verified).toBe(false);

    const gate = evaluateSettlementGate({
      method: 'upi',
      netPaise: -12000,
      settlePaise: 12000,
      upiId: 'amit@ybl',
      paymentStatus: verifyRes.status,
      providerVerified: verifyRes.verified,
    });
    expect(gate.allowed).toBe(false);

    // Ensure diagnostic log masks sensitive VPA & strips forbidden credentials
    const diag = createUpiDiagnosticEntry({
      stage: 'PAYMENT_FAILED',
      status: verifyRes.status,
      txRef: 'SFFAIL01',
      upiId: 'amitsharma@ybl',
      uri: 'upi://pay?pa=amitsharma%40ybl&am=120.00',
      reason: verifyRes.reason,
      extra: { pin: '123456', otp: '9988' },
    });
    expect(diag.maskedVpa).toBe('am***ma@ybl');
    expect(diag.maskedUri).not.toContain('amitsharma');
    expect(diag.pin).toBe('[REDACTED]');
    expect(diag.otp).toBe('[REDACTED]');
    expect(maskUpiId('harshit@okaxis')).toBe('ha***it@okaxis');
    expect(maskUpiUriForLogs('upi://pay?pa=harshit%40okaxis&am=10.00')).not.toContain('harshit');
  });

  it('10. verifies SUCCESS only via trusted server confirmation (never unverified client)', async () => {
    // Unconfigured client without server verifier stays PENDING
    const unverified = await verifyPaymentStatus({
      txRef: 'SFPEND01',
      expectedPaise: 9000,
      upiId: 'amit@okaxis',
    });
    expect(unverified.status).toBe(PAYMENT_STATUS.PENDING);
    expect(unverified.verified).toBe(false);

    // Trusted server response marks SUCCESS with UTR
    const serverOk = await verifyPaymentStatus({
      txRef: 'SFOK0001',
      expectedPaise: 9000,
      upiId: 'amit@okaxis',
      verifierFn: vi.fn(async ({ txRef, expectedPaise }) => ({
        txRef,
        status: PAYMENT_STATUS.SUCCESS,
        verified: true,
        amountPaise: expectedPaise,
        utr: '432910094812',
      })),
    });
    expect(serverOk.status).toBe(PAYMENT_STATUS.SUCCESS);
    expect(serverOk.verified).toBe(true);
    expect(serverOk.utr).toBe('432910094812');

    // Amount tampering from server mismatch must NOT verify
    const tamperedServer = await verifyPaymentStatus({
      txRef: 'SFOK0001',
      expectedPaise: 9000,
      upiId: 'amit@okaxis',
      verifierFn: async () => ({
        txRef: 'SFOK0001',
        status: PAYMENT_STATUS.SUCCESS,
        verified: true,
        amountPaise: 100, // wrong paise
      }),
    });
    expect(tamperedServer.status).toBe(PAYMENT_STATUS.PENDING);
    expect(tamperedServer.verified).toBe(false);
  });

  it('11. supports Partial settlement once payment is verified SUCCESS or DEMO_PAYMENT', async () => {
    const friends = [{ id: 'amit', name: 'Amit' }];
    const expenses = [
      {
        id: 'e1',
        title: 'Dinner',
        category: 'FOOD',
        type: 'split',
        date: '2026-12-01',
        paidBy: 'amit',
        totalPaise: 100000, // ₹1000
        splits: [
          { memberId: 'you', amountPaise: 50000 },
          { memberId: 'amit', amountPaise: 50000 },
        ],
      },
    ];

    // Partial ₹200 of ₹500 owed via verified SUCCESS
    const gate = evaluateSettlementGate({
      method: 'upi',
      netPaise: -50000,
      settlePaise: 20000,
      upiId: 'amit@okaxis',
      paymentStatus: PAYMENT_STATUS.SUCCESS,
      providerVerified: true,
    });
    expect(gate.allowed).toBe(true);

    const afterPartial = computeLedgerSummary(friends, [
      ...expenses,
      {
        id: 's1',
        type: 'settlement',
        paidBy: 'you',
        recipientId: 'amit',
        totalPaise: 20000,
        splits: [],
      },
    ]);
    expect(afterPartial.byFriend.amit.netPaise).toBe(-30000);
  });

  it('12. completes Full settlement to ₹0 and allows explicit DEMO_PAYMENT only in demo mode', async () => {
    const demoBlockedInProd = await verifyPaymentStatus({
      txRef: 'SFDEMO01',
      expectedPaise: 30000,
      upiId: 'amit@okaxis',
      isDemoMode: false,
      simulateDemo: true,
    });
    expect(demoBlockedInProd.status).toBe(PAYMENT_STATUS.PENDING);

    const demoAllowedOffline = await verifyPaymentStatus({
      txRef: 'SFDEMO01',
      expectedPaise: 30000,
      upiId: 'amit@okaxis',
      isDemoMode: true,
      simulateDemo: true,
    });
    expect(demoAllowedOffline.status).toBe(PAYMENT_STATUS.DEMO_PAYMENT);
    expect(demoAllowedOffline.verified).toBe(false);

    // DEMO_PAYMENT blocked if allowDemoPayment=false (cloud mode)
    expect(
      evaluateSettlementGate({
        method: 'upi',
        netPaise: -30000,
        settlePaise: 30000,
        upiId: 'amit@okaxis',
        paymentStatus: PAYMENT_STATUS.DEMO_PAYMENT,
        providerVerified: false,
        allowDemoPayment: false,
      }).allowed
    ).toBe(false);

    // Full settlement via DEMO_PAYMENT in offline demo mode clears balance to ₹0
    expect(
      evaluateSettlementGate({
        method: 'upi',
        netPaise: -30000,
        settlePaise: 30000,
        upiId: 'amit@okaxis',
        paymentStatus: PAYMENT_STATUS.DEMO_PAYMENT,
        providerVerified: false,
        allowDemoPayment: true,
      }).allowed
    ).toBe(true);

    const afterFull = computeLedgerSummary(
      [{ id: 'amit', name: 'Amit' }],
      [
        {
          id: 'e1',
          type: 'split',
          paidBy: 'amit',
          totalPaise: 60000,
          splits: [
            { memberId: 'you', amountPaise: 30000 },
            { memberId: 'amit', amountPaise: 30000 },
          ],
        },
        {
          id: 's1',
          type: 'settlement',
          paidBy: 'you',
          recipientId: 'amit',
          totalPaise: 30000,
          splits: [],
        },
      ]
    );
    expect(afterFull.byFriend.amit.netPaise).toBe(0);
  });

  it('13. auto-polls PENDING and auto-settles ONLY upon verified server SUCCESS, halting on FAILED', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    const settled = [];
    const failed = [];

    const poller = startPaymentStatusPolling({
      txRef: 'SFPOLL01',
      expectedPaise: 25000,
      upiId: 'amit@okaxis',
      intervalMs: 1000,
      verifierFn: async ({ txRef, expectedPaise }) => {
        callCount += 1;
        if (callCount < 2) {
          return { txRef, status: PAYMENT_STATUS.PENDING, verified: false };
        }
        return {
          txRef,
          status: PAYMENT_STATUS.SUCCESS,
          verified: true,
          amountPaise: expectedPaise,
          utr: '433000112233',
        };
      },
      onVerifiedSuccess: (res) => settled.push(res),
      onFailed: (res) => failed.push(res),
    });

    expect(poller.active).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toHaveLength(0); // still PENDING on attempt 1

    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toHaveLength(1); // auto-settled on attempt 2 after verified SUCCESS
    expect(settled[0].utr).toBe('433000112233');
    expect(failed).toHaveLength(0);

    // Ensure FAILED status halts polling cleanly and never invokes onVerifiedSuccess
    const settledFailCase = [];
    const failedCase = [];
    startPaymentStatusPolling({
      txRef: 'SFPOLL02',
      expectedPaise: 25000,
      upiId: 'amit@okaxis',
      intervalMs: 1000,
      verifierFn: async () => ({
        txRef: 'SFPOLL02',
        status: PAYMENT_STATUS.FAILED,
        verified: false,
        reason: 'Declined due to security reason',
      }),
      onVerifiedSuccess: (res) => settledFailCase.push(res),
      onFailed: (res) => failedCase.push(res),
    });

    await vi.advanceTimersByTimeAsync(1000);
    expect(settledFailCase).toHaveLength(0);
    expect(failedCase).toHaveLength(1);
    expect(failedCase[0].reason).toContain('security reason');

    // Without server endpoint, auto-polling stays inactive (never fakes SUCCESS)
    const noServer = startPaymentStatusPolling({
      txRef: 'SFPOLL03',
      expectedPaise: 25000,
      upiId: 'amit@okaxis',
    });
    expect(noServer.active).toBe(false);

    vi.useRealTimers();
  });
});

function decodeQrUriFromLibrary(uri) {
  const qr = QRCode.create(uri, { errorCorrectionLevel: 'M' });
  return decodeQrSegmentsText(qr);
}

describe('SplitFeed UPI QR Mode Toggle & Payload Verification Suite (8 Cases)', () => {
  it('1. With Amount QR contains valid formatted am parameter', () => {
    const uri = buildUpiDeepLink({
      upiId: 'harshit@okaxis',
      payeeName: 'Harshit',
      amountPaise: 45075,
      txRef: 'SFMODE0001',
      includeAmount: true,
    });
    const parsed = parseUpiUri(uri);
    expect(parsed.valid).toBe(true);
    expect(parsed.params.am).toBe('450.75');
    expect(parsed.params.cu).toBe('INR');
  });

  it('2. VPA Only QR does not contain am parameter at all', () => {
    const uri = buildUpiDeepLink({
      upiId: 'harshit@okaxis',
      payeeName: 'Harshit',
      amountPaise: 45075,
      txRef: 'SFMODE0002',
      includeAmount: false,
    });
    expect(uri).not.toContain('am=');
    const parsed = parseUpiUri(uri);
    expect(parsed.valid).toBe(true);
    expect(parsed.params.pa).toBe('harshit@okaxis');
    expect(parsed.params.pn).toBe('Harshit');
    expect(parsed.params.cu).toBe('INR');
    expect(parsed.params.am).toBeUndefined();
  });

  it('3. VPA Only works even when amount is missing, zero, negative, or invalid float', () => {
    for (const badAmount of [undefined, null, 0, -500, NaN, 12.34]) {
      const { dynamicUri, staticUri, selectedUri } = resolveUpiQrSelection({
        upiId: 'amit@ybl',
        payeeName: 'Amit',
        amountPaise: badAmount,
        txRef: 'SFVPAONLY3',
        includeAmountInQr: false,
      });
      expect(dynamicUri).toBe('');
      expect(staticUri.startsWith('upi://pay?')).toBe(true);
      expect(staticUri).not.toContain('am=');
      expect(selectedUri).toBe(staticUri);
    }
  });

  it('4. Invalid UPI ID does not generate a QR in either mode', () => {
    for (const includeAmountInQr of [true, false]) {
      const { dynamicUri, staticUri, selectedUri } = resolveUpiQrSelection({
        upiId: 'invalid-vpa-without-at',
        payeeName: 'Amit',
        amountPaise: 10000,
        txRef: 'SFBADVPA4',
        includeAmountInQr,
      });
      expect(dynamicUri).toBe('');
      expect(staticUri).toBe('');
      expect(selectedUri).toBe('');
    }
  });

  it('5. Invalid amount is rejected in With Amount mode', () => {
    for (const badAmount of [undefined, null, 0, -100, NaN, Infinity, 99.5]) {
      const { dynamicUri, selectedUri } = resolveUpiQrSelection({
        upiId: 'amit@okaxis',
        payeeName: 'Amit',
        amountPaise: badAmount,
        txRef: 'SFBADAMT5',
        includeAmountInQr: true,
      });
      expect(dynamicUri).toBe('');
      expect(selectedUri).toBe('');
    }
  });

  it('6. Decoded QR bit-segment content exactly matches selected URI in both modes', async () => {
    const withAmount = resolveUpiQrSelection({
      upiId: 'amit@okicici',
      payeeName: 'Amit',
      amountPaise: 12500,
      txRef: 'SFDECODE6A',
      includeAmountInQr: true,
    });
    expect(decodeQrUriFromLibrary(withAmount.selectedUri)).toBe(withAmount.selectedUri);
    expect(validateQrPayload(withAmount.selectedUri, withAmount.selectedUri).valid).toBe(true);

    const vpaOnly = resolveUpiQrSelection({
      upiId: 'amit@okicici',
      payeeName: 'Amit',
      amountPaise: 12500,
      txRef: 'SFDECODE6B',
      includeAmountInQr: false,
    });
    expect(decodeQrUriFromLibrary(vpaOnly.selectedUri)).toBe(vpaOnly.selectedUri);
    expect(validateQrPayload(vpaOnly.selectedUri, vpaOnly.selectedUri).valid).toBe(true);
  });

  it('7. Switching QR modes updates selectedUri and rendered QR image payload cleanly', async () => {
    const args = {
      upiId: 'amit@okaxis',
      payeeName: 'Amit',
      amountPaise: 25000,
      note: 'Dinner split',
      txRef: 'SFSWITCH7',
    };
    const modeAmount = resolveUpiQrSelection({ ...args, includeAmountInQr: true });
    const modeVpaOnly = resolveUpiQrSelection({ ...args, includeAmountInQr: false });

    expect(modeAmount.selectedUri).not.toBe(modeVpaOnly.selectedUri);
    expect(modeAmount.selectedUri).toContain('am=250.00');
    expect(modeVpaOnly.selectedUri).not.toContain('am=');

    const [pngAmount, pngVpaOnly] = await Promise.all([
      QRCode.toDataURL(modeAmount.selectedUri),
      QRCode.toDataURL(modeVpaOnly.selectedUri),
    ]);
    expect(pngAmount.startsWith('data:image/png;base64,')).toBe(true);
    expect(pngVpaOnly.startsWith('data:image/png;base64,')).toBe(true);
    expect(pngAmount).not.toBe(pngVpaOnly);
  });

  it('8. Never double-encodes spaces or pre-encoded URI strings', () => {
    const uri = buildUpiDeepLink({
      upiId: 'amit@okaxis',
      payeeName: 'Amit%20Kumar',
      amountPaise: 10000,
      note: 'Coffee%20%26%20Waffles',
      txRef: 'SFENCODE8',
      includeAmount: true,
    });
    expect(uri).not.toContain('%2520');
    expect(uri).not.toContain('%25');
    expect(uri).toContain('pn=Amit%20Kumar');
    expect(uri).toContain('tn=Coffee%20Waffles');
  });
});
