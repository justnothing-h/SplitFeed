// @ts-nocheck
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:alerts@outlays.in";

  if (req.method === "GET") {
    return json({
      configured: Boolean(vapidPublicKey && vapidPrivateKey),
      publicKey: vapidPublicKey,
    });
  }

  let body: { action?: string; expenseId?: string; testSelf?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  if (body?.action === "public-key") {
    return json({
      configured: Boolean(vapidPublicKey && vapidPrivateKey),
      publicKey: vapidPublicKey,
    });
  }

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return json(
      {
        sent: 0,
        skipped: true,
        reason: "VAPID push secrets are not configured on this Supabase project yet.",
      },
      200
    );
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader) {
    return json({ error: "Missing Authorization header" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return json({ error: "Unauthorized" }, 401);
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const admin = createClient(supabaseUrl, serviceRoleKey);
  let targetPayloads: Array<{
    recipientUserId: string;
    title: string;
    body: string;
    tag: string;
    url: string;
  }> = [];

  if (body.testSelf) {
    targetPayloads = [
      {
        recipientUserId: user.id,
        title: "Outlays Push Active",
        body: "Device notifications are enabled for expenses and settlements.",
        tag: `outlays-test-${Date.now()}`,
        url: "/",
      },
    ];
  } else {
    // Only dispatch notifications authored by this authenticated user in the last 3 minutes
    const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    let query = admin
      .from("expense_notifications")
      .select("id, recipient_user_id, title, message, expense_id, created_at")
      .eq("actor_user_id", user.id)
      .gte("created_at", threeMinutesAgo)
      .order("created_at", { ascending: false })
      .limit(20);

    if (body.expenseId) {
      query = query.eq("expense_id", body.expenseId);
    }

    const { data: notifRows, error: notifErr } = await query;
    if (notifErr) {
      return json({ sent: 0, error: notifErr.message }, 500);
    }

    targetPayloads = (notifRows || [])
      .filter((row) => row.recipient_user_id && row.recipient_user_id !== user.id)
      .map((row) => ({
        recipientUserId: row.recipient_user_id,
        title: row.title || "Outlays",
        body: row.message || "Ledger updated.",
        tag: `outlays-notif-${row.id}`,
        url: "/",
      }));
  }

  if (targetPayloads.length === 0) {
    return json({ sent: 0, recipients: 0 });
  }

  const recipientIds = [...new Set(targetPayloads.map((p) => p.recipientUserId))];
  const { data: subs, error: subErr } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", recipientIds);

  if (subErr || !subs || subs.length === 0) {
    return json({ sent: 0, recipients: recipientIds.length });
  }

  let sentCount = 0;
  const expiredSubIds: string[] = [];

  for (const payload of targetPayloads) {
    const recipientSubs = subs.filter((s) => s.user_id === payload.recipientUserId);
    for (const sub of recipientSubs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify({
            title: payload.title,
            body: payload.body,
            tag: payload.tag,
            url: payload.url,
          }),
          { TTL: 86400 }
        );
        sentCount += 1;
      } catch (err) {
        const statusCode = err?.statusCode || err?.status;
        if (statusCode === 404 || statusCode === 410) {
          expiredSubIds.push(sub.id);
        }
      }
    }
  }

  if (expiredSubIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", expiredSubIds);
  }

  return json({ sent: sentCount, cleaned: expiredSubIds.length });
});
