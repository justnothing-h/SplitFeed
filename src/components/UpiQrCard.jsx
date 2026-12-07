import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { QrCode, CheckCircle2, AlertTriangle, Copy, Check, Download } from 'lucide-react';
import { formatRupees } from '../engine/ledger.js';
import { validateQrPayload, decodeQrSegmentsText } from '../engine/upiPayment.js';

/**
 * Dedicated UPI QR Generator & Validator:
 * - Strictly validates QR payload AND encoded QR byte segments against `selectedUri`.
 * - Supports toggling between Exact-Amount URI (`am=`) and Static VPA Only URI (without `am=`).
 * - Provides 1-tap Copy UPI ID and Save QR PNG for mobile "Scan from Gallery" flows.
 */
export function UpiQrCard({
  upiId = '',
  dynamicUri,
  staticUri,
  settlePaise,
  includeAmountInQr,
  onToggleIncludeAmount,
  onQrValidated,
}) {
  const selectedUri = includeAmountInQr ? dynamicUri : staticUri;
  const hasAnyValidVpaUri = Boolean(dynamicUri || staticUri);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [validation, setValidation] = useState({ valid: false, reason: '' });
  const [copiedVpa, setCopiedVpa] = useState(false);

  useEffect(() => {
    let active = true;
    if (!selectedUri) {
      setQrDataUrl('');
      const missingReason = includeAmountInQr
        ? 'Enter a valid positive amount for With Amount QR, or switch to VPA Only.'
        : 'Enter a valid UPI ID to generate QR.';
      setValidation({ valid: false, reason: missingReason });
      if (hasAnyValidVpaUri) {
        onQrValidated?.({ valid: false, reason: missingReason, uri: '' });
      }
      return () => {
        active = false;
      };
    }

    const check = validateQrPayload(selectedUri, selectedUri);
    if (!check.valid) {
      setQrDataUrl('');
      setValidation(check);
      onQrValidated?.({ valid: false, reason: check.reason, uri: selectedUri });
      return () => {
        active = false;
      };
    }

    // Verify encoded QR matrix segments decode back strictly to `selectedUri`
    try {
      const qrObj = QRCode.create(selectedUri, { errorCorrectionLevel: 'M' });
      const decodedSegments = decodeQrSegmentsText(qrObj);
      if (decodedSegments !== selectedUri) {
        const mismatchReason = 'Encoded QR bit-segments do not match selected UPI URI.';
        setQrDataUrl('');
        setValidation({ valid: false, reason: mismatchReason });
        onQrValidated?.({ valid: false, reason: mismatchReason, uri: selectedUri });
        return () => {
          active = false;
        };
      }
    } catch (err) {
      const createErr = err?.message || 'Unable to encode QR payload.';
      setQrDataUrl('');
      setValidation({ valid: false, reason: createErr });
      onQrValidated?.({ valid: false, reason: createErr, uri: selectedUri });
      return () => {
        active = false;
      };
    }

    setValidation(check);
    onQrValidated?.({ valid: true, reason: '', uri: selectedUri });

    QRCode.toDataURL(selectedUri, {
      width: 192,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0A0A0C',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        if (active) {
          setQrDataUrl('');
          const errMsg = err?.message || 'Failed to render QR image.';
          setValidation({ valid: false, reason: errMsg });
          onQrValidated?.({ valid: false, reason: errMsg, uri: selectedUri });
        }
      });

    return () => {
      active = false;
    };
  }, [selectedUri, includeAmountInQr, hasAnyValidVpaUri, onQrValidated]);

  if (!hasAnyValidVpaUri) return null;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#121216] p-3.5">
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <span className="flex items-center gap-1.5 font-mono-num text-[11px] font-semibold text-zinc-300">
          <QrCode className="h-3.5 w-3.5 text-zinc-400" />
          <span>UPI QR</span>
        </span>

        <div className="flex items-center gap-1 rounded-full bg-black p-0.5 font-mono-num text-[10px]">
          <button
            type="button"
            onClick={() => onToggleIncludeAmount(true)}
            className={`rounded-full px-2.5 py-0.5 transition-colors ${
              includeAmountInQr
                ? 'bg-white font-bold text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            With Amount
          </button>
          <button
            type="button"
            onClick={() => onToggleIncludeAmount(false)}
            className={`rounded-full px-2.5 py-0.5 transition-colors ${
              !includeAmountInQr
                ? 'bg-white font-bold text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            VPA Only
          </button>
        </div>
      </div>

      {!validation.valid ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-[#F87171]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{validation.reason}</span>
        </div>
      ) : (
        <div className="flex flex-col items-center">
          {qrDataUrl && (
            <img
              key={selectedUri}
              src={qrDataUrl}
              alt={
                includeAmountInQr
                  ? `Validated UPI QR for ${formatRupees(settlePaise)}`
                  : 'Validated VPA Only UPI QR'
              }
              className="h-36 w-36 rounded-xl bg-white p-1.5"
            />
          )}
          <div className="mt-2 flex items-center gap-1 font-mono-num text-[10.5px] text-[#4ADE80]">
            <CheckCircle2 className="h-3 w-3" />
            <span>
              {includeAmountInQr
                ? `${formatRupees(settlePaise)} QR ready`
                : 'VPA Only QR ready'}
            </span>
          </div>

          <div className="mt-3 flex w-full items-center justify-center gap-2">
            {upiId && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(upiId);
                    setCopiedVpa(true);
                    setTimeout(() => setCopiedVpa(false), 2000);
                  } catch {
                    // Ignore clipboard block
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black px-3 py-1.5 font-mono-num text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white"
              >
                {copiedVpa ? (
                  <>
                    <Check className="h-3 w-3 text-[#4ADE80]" />
                    <span>Copied UPI</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy UPI ID</span>
                  </>
                )}
              </button>
            )}
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={`outlays-upi-${settlePaise || 'vpa'}.png`}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black px-3 py-1.5 font-mono-num text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white"
              >
                <Download className="h-3 w-3" />
                <span>Save QR</span>
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
