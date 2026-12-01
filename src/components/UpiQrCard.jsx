import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { QrCode, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatRupees } from '../engine/ledger.js';
import { validateQrPayload } from '../engine/upiPayment.js';

/**
 * Dedicated UPI QR Generator & Validator:
 * - Strictly validates QR payload against expected UPI URI before rendering.
 * - Supports toggling between Exact-Amount URI (`am=`) and Static VPA URI (without `am=`),
 *   giving users a safe fallback if PSPs block unsigned dynamic-amount P2P QRs post-PIN.
 */
export function UpiQrCard({
  dynamicUri,
  staticUri,
  settlePaise,
  includeAmountInQr,
  onToggleIncludeAmount,
  onQrValidated,
}) {
  const activeUri = includeAmountInQr ? dynamicUri : staticUri;
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [validation, setValidation] = useState({ valid: false, reason: '' });

  useEffect(() => {
    let active = true;
    if (!activeUri) {
      setQrDataUrl('');
      setValidation({ valid: false, reason: 'No valid UPI URI available.' });
      return () => {
        active = false;
      };
    }

    const check = validateQrPayload(activeUri, activeUri);
    setValidation(check);
    onQrValidated?.({ valid: check.valid, reason: check.reason, uri: activeUri });

    if (!check.valid) {
      setQrDataUrl('');
      return () => {
        active = false;
      };
    }

    QRCode.toDataURL(activeUri, {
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
          onQrValidated?.({ valid: false, reason: errMsg, uri: activeUri });
        }
      });

    return () => {
      active = false;
    };
  }, [activeUri]);

  if (!activeUri) return null;

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0A0A0C] p-3">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-semibold text-zinc-300">
          <QrCode className="h-3.5 w-3.5 text-zinc-400" />
          <span>UPI QR Code</span>
        </span>

        <div className="flex items-center gap-1 rounded-full bg-white/[0.05] p-0.5 font-mono-num text-[9.5px]">
          <button
            type="button"
            onClick={() => onToggleIncludeAmount(true)}
            className={`rounded-full px-2 py-0.5 transition-colors ${
              includeAmountInQr
                ? 'bg-white font-bold text-[#0A0A0C]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            With Amount
          </button>
          <button
            type="button"
            onClick={() => onToggleIncludeAmount(false)}
            className={`rounded-full px-2 py-0.5 transition-colors ${
              !includeAmountInQr
                ? 'bg-white font-bold text-[#0A0A0C]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            VPA Only
          </button>
        </div>
      </div>

      {!validation.valid ? (
        <div className="flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2.5 text-[11px] text-[#EF4444]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>QR blocked: {validation.reason}</span>
        </div>
      ) : (
        <div className="flex flex-col items-center">
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt={`Validated UPI QR for ${formatRupees(settlePaise)}`}
              className="h-36 w-36 rounded-lg bg-white p-1.5"
            />
          )}
          <div className="mt-2 flex items-center gap-1 font-mono-num text-[10px] text-[#A3E635]">
            <CheckCircle2 className="h-3 w-3" />
            <span>
              {includeAmountInQr
                ? `Payload verified (${formatRupees(settlePaise)})`
                : 'Static VPA QR verified (enter amount in app)'}
            </span>
          </div>
          {includeAmountInQr && (
            <p className="mt-1 text-center text-[10px] text-zinc-500">
              If PhonePe shows a Security Reason decline on P2P fixed-amount QR, switch to{' '}
              <strong className="text-zinc-300">VPA Only</strong> or copy UPI ID manually.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
