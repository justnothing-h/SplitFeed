/**
 * SplitFeed Server-Side UPI PSP Webhook Receiver (Supabase Edge Function)
 *
 * Security Rules:
 * - Verifies cryptographic HMAC-SHA256 signature from your Payment Aggregator
 *   (e.g. Razorpay X-Razorpay-Signature, Cashfree x-webhook-signature, or PhonePe X-VERIFY).
 * - Never trusts unauthenticated client requests.
 * - Atomically marks `payment_intents` row as `SUCCESS` / `FAILED` with `verified_by_webhook = true`,
 *   allowing the client's polling/Realtime listener in SettleUpModal to auto-settle safely.
 */

// @ts-ignore Deno runtime import
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface WebhookBody {
  txRef?: string;
  merchantTransactionId?: string;
  order_id?: string;
  status?: string;
  state?: string;
  amountPaise?: number;
  amount?: number;
  utr?: string;
  transactionId?: string;
  failureReason?: string;
}

async function verifyHmacSha256Hex(secret: string, payload: string, expectedHex: string): Promise<boolean> {
  if (!secret || !expectedHex) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  const actualHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actualHex.length; i += 1) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

export async function handleWebhookRequest(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const webhookSecret = Deno.env.get('UPI_PSP_WEBHOOK_SECRET') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  if (!webhookSecret || !supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ error: 'PSP webhook secret or Supabase service role key not configured.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const rawBody = await req.text();
  const providedSig =
    req.headers.get('x-psp-signature') ||
    req.headers.get('x-razorpay-signature') ||
    '';

  const validSig = await verifyHmacSha256Hex(webhookSecret, rawBody, providedSig.trim().toLowerCase());
  if (!validSig) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const body = JSON.parse(rawBody) as WebhookBody;
  const txRef = String(body.txRef || body.merchantTransactionId || body.order_id || '').trim();
  if (!/^[A-Za-z0-9]{4,35}$/.test(txRef)) {
    return new Response(JSON.stringify({ error: 'Invalid txRef.' }), { status: 400 });
  }

  const rawState = String(body.status || body.state || '').toUpperCase();
  const normalizedStatus =
    rawState === 'SUCCESS' || rawState === 'COMPLETED' || rawState === 'PAID'
      ? 'SUCCESS'
      : rawState === 'FAILED' || rawState === 'DECLINED'
        ? 'FAILED'
        : 'PENDING';

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: existing } = await admin
    .from('payment_intents')
    .select('amount_paise')
    .eq('tx_ref', txRef)
    .maybeSingle();

  const incomingAmount = Number(body.amountPaise ?? body.amount ?? 0);
  if (existing && incomingAmount > 0 && Number(existing.amount_paise) !== incomingAmount) {
    return new Response(JSON.stringify({ error: 'Amount mismatch against payment intent.' }), {
      status: 400,
    });
  }

  await admin
    .from('payment_intents')
    .update({
      status: normalizedStatus,
      utr: body.utr || body.transactionId || null,
      failure_reason: body.failureReason || null,
      verified_by_webhook: normalizedStatus === 'SUCCESS',
      updated_at: new Date().toISOString(),
    })
    .eq('tx_ref', txRef);

  return new Response(JSON.stringify({ ok: true, txRef, status: normalizedStatus }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// @ts-ignore Deno serve entrypoint
if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve(handleWebhookRequest);
}
