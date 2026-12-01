/**
 * SplitFeed Server-Side UPI Payment Verification Scaffold (Supabase Edge Function)
 *
 * Security Rules:
 * - Never trust client-reported success booleans, QR scans, or screenshots.
 * - Query the onboarded Payment Aggregator / PSP Status Check API (e.g., PhonePe PG,
 *   Razorpay, Cashfree) or verified webhook records keyed by unique `txRef`.
 * - Verify HTTP HMAC / X-VERIFY signatures on incoming PSP webhooks before updating status.
 * - Never receive, store, or log UPI PINs, OTPs, or banking credentials.
 */

// @ts-ignore Deno runtime import when deployed as Supabase Edge Function
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface VerifyRequest {
  txRef?: string;
  expectedPaise?: number;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export async function handleVerifyRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return json({ status: 'FAILED', verified: false, reason: 'Missing authorization token.' }, 401);
    }

    const body = (await req.json()) as VerifyRequest;
    const txRef = String(body?.txRef || '').trim();
    const expectedPaise = Number(body?.expectedPaise || 0);

    if (!/^[A-Za-z0-9]{4,35}$/.test(txRef) || !Number.isInteger(expectedPaise) || expectedPaise <= 0) {
      return json({ status: 'FAILED', verified: false, reason: 'Invalid txRef or amountPaise.' }, 400);
    }

    // Example lookup against a server-written PSP webhook ledger table (`payment_intents`)
    // populated ONLY after HMAC/SHA-256 signature verification from PhonePe PG / Razorpay / Cashfree.
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceKey) {
      return json(
        {
          txRef,
          status: 'PENDING',
          verified: false,
          reason: 'PSP server verification credentials are not configured on this environment.',
        },
        200
      );
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data, error } = await admin
      .from('payment_intents')
      .select('tx_ref, status, amount_paise, utr, failure_reason, verified_by_webhook')
      .eq('tx_ref', txRef)
      .maybeSingle();

    if (error || !data) {
      return json({
        txRef,
        status: 'PENDING',
        verified: false,
        reason: 'Awaiting signed PSP webhook confirmation.',
      });
    }

    if (data.status === 'FAILED') {
      return json({
        txRef,
        status: 'FAILED',
        verified: false,
        reason: data.failure_reason || 'Declined by PSP / bank risk control.',
      });
    }

    if (
      data.verified_by_webhook === true &&
      data.status === 'SUCCESS' &&
      Number(data.amount_paise) === expectedPaise
    ) {
      return json({
        txRef,
        status: 'SUCCESS',
        verified: true,
        amountPaise: expectedPaise,
        utr: data.utr || '',
      });
    }

    return json({
      txRef,
      status: 'PENDING',
      verified: false,
      reason: 'Transaction still pending confirmation.',
    });
  } catch (err) {
    return json(
      {
        status: 'PENDING',
        verified: false,
        reason: err instanceof Error ? err.message : 'Verification error',
      },
      500
    );
  }
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

// @ts-ignore Deno serve entrypoint
if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve(handleVerifyRequest);
}
