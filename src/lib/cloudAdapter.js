import { supabase } from './supabaseClient.js';

/**
 * Pure mapper converting Supabase rows (friends, expenses + expense_splits + expense_audit_logs)
 * into the exact shape consumed by Outlays Integer Paise Engine (src/engine/ledger.js).
 */
export function mapCloudDataToLedger(currentUserId, dbFriends, dbExpenses) {
  const friendByLinkedUserId = new Map();
  const friendIdsSet = new Set();

  const friends = (dbFriends || []).map((f) => {
    friendIdsSet.add(f.id);
    if (f.linked_user_id) {
      friendByLinkedUserId.set(f.linked_user_id, f.id);
    }
    return {
      id: f.id,
      name: f.linked_profile?.display_name || f.name,
      handle: f.contact_value || '',
      avatarId: f.linked_profile?.avatar_id || f.avatar_id || 'orb',
      avatarUrl: f.linked_profile?.avatar_url || f.avatar_url || null,
      accentColor: f.linked_profile?.accent_color || f.accent_color || '#00F0FF',
      upiId: f.linked_profile?.upi_id || f.upi_id || '',
      linkedUserId: f.linked_user_id || null,
      isShadow: !f.linked_user_id,
    };
  });

  const resolveMemberId = (userId, friendId) => {
    if (userId && userId === currentUserId) return 'you';
    if (userId && friendByLinkedUserId.has(userId)) {
      return friendByLinkedUserId.get(userId);
    }
    if (friendId && friendIdsSet.has(friendId)) {
      return friendId;
    }
    return friendId || userId || 'unknown';
  };

  const expenses = (dbExpenses || []).map((row) => {
    const paidBy = resolveMemberId(row.paid_by_user_id, row.paid_by_friend_id);
    const recipientId =
      row.expense_type === 'settlement'
        ? resolveMemberId(row.recipient_user_id, row.recipient_friend_id)
        : undefined;

    const splits = (row.expense_splits || []).map((s) => ({
      id: s.id,
      memberId: resolveMemberId(s.user_id, s.friend_id),
      amountPaise: s.amount_paise,
      isSettled: Boolean(s.is_settled),
      settledAt: s.settled_at ? new Date(s.settled_at).getTime() : null,
      settlementExpenseId: s.settlement_expense_id || null,
    }));

    const auditLogs = [...(row.expense_audit_logs || [])]
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .map((log) => ({
        id: log.id,
        action: log.action,
        actorName: log.actor_name,
        summaryText: log.summary_text,
        oldTotalPaise: log.old_total_paise,
        newTotalPaise: log.new_total_paise,
        createdAt: log.created_at ? new Date(log.created_at).getTime() : Date.now(),
      }));

    const awaitingPartyIds = Array.isArray(row.awaiting_user_ids)
      ? row.awaiting_user_ids.map((uid) => resolveMemberId(uid, null))
      : [];
    const verifiedByPartyIds = Array.isArray(row.verified_by_user_ids)
      ? row.verified_by_user_ids.map((uid) => resolveMemberId(uid, null))
      : [];
    const createdByActor = row.created_by ? resolveMemberId(row.created_by, null) : null;

    return {
      id: row.id,
      title: row.title,
      note: row.note || '',
      category: row.category,
      type: row.expense_type,
      date: row.expense_date,
      time: row.expense_time,
      createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
      paidBy,
      recipientId,
      totalPaise: row.total_paise,
      splitMode: row.split_mode || 'equal',
      splits,
      auditLogs,
      createdBy: createdByActor,
      verificationStatus: row.verification_status || 'verified',
      awaitingPartyIds,
      verifiedByPartyIds,
      isLocked: Boolean(row.is_locked),
      integrityHash: row.integrity_hash || '',
    };
  });

  return { friends, expenses };
}

export function mapCloudNotification(row) {
  return {
    id: row.id,
    actorName: row.actor_name,
    expenseId: row.expense_id,
    action: row.action,
    title: row.title,
    message: row.message,
    amountPaise: row.amount_paise || 0,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

/**
 * Check if a Supabase error indicates tables or RPCs haven't been created yet.
 */
export function isSchemaMissingError(error) {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.code === 'PGRST202' ||
    error.code === 'PGRST200' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('could not find a relationship')
  );
}

export async function fetchMyProfile(userId) {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function checkHandleAvailable(handle) {
  if (!supabase || !handle?.trim()) return false;
  const { data, error } = await supabase.rpc('check_handle_available', {
    p_handle: handle.trim(),
  });
  if (error) return true;
  return Boolean(data);
}

export async function searchRegisteredUsers(query = '') {
  if (!supabase) return [];
  let { data, error } = await supabase.rpc('search_registered_users_v2', {
    p_query: query.trim(),
  });
  if (error && isSchemaMissingError(error)) {
    const fallback = await supabase.rpc('search_registered_users', {
      p_query: query.trim(),
    });
    data = fallback.data;
    error = fallback.error;
  }
  if (error) return [];
  return (data || []).map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    handle: row.handle,
    avatarId: row.avatar_id || 'orb',
    avatarUrl: row.avatar_url || null,
    accentColor: row.accent_color || '#E4E4E7',
    contactHint: row.contact_hint || row.handle,
    alreadyAdded: Boolean(row.already_added),
    createdAt: row.created_at || null,
  }));
}

export async function completeOnboardingProfile(userId, fields) {
  if (!supabase) throw new Error('Supabase not configured');

  const mutableFields = {
    display_name: fields.displayName.trim(),
    phone: fields.phone?.trim() || null,
    avatar_id: fields.avatarId,
    accent_color: fields.accentColor,
    onboarded: true,
  };
  if (fields.email?.trim()) {
    mutableFields.email = fields.email.trim();
  } else if (!fields.isProfileUpdate) {
    mutableFields.email = null;
  }
  if (fields.avatarUrl !== undefined) {
    mutableFields.avatar_url = fields.avatarUrl || null;
  }
  if (fields.upiId !== undefined) {
    mutableFields.upi_id = fields.upiId?.trim() || null;
  }

  let query;
  if (fields.isProfileUpdate) {
    // Preserve immutable username (@handle) on existing profiles
    query = supabase
      .from('profiles')
      .update(mutableFields)
      .eq('id', userId)
      .select('*')
      .single();
  } else {
    const upsertBody = {
      id: userId,
      ...mutableFields,
      handle:
        fields.handle.trim() ||
        `@${fields.displayName.trim().toLowerCase().replace(/\s+/g, '')}`,
    };
    query = supabase.from('profiles').upsert(upsertBody).select('*').single();
  }

  const { data: updated, error: updateErr } = await query;

  if (updateErr) {
    if (updateErr.code === '23505') {
      const msg = String(updateErr.message || '').toLowerCase();
      if (msg.includes('phone')) {
        throw new Error('That phone number is already registered to another account.');
      }
      if (msg.includes('handle')) {
        throw new Error('That @handle is already taken. Please choose another.');
      }
      throw new Error('Handle, phone, or email is already registered to another account.');
    }
    throw updateErr;
  }

  // Keep Supabase auth user metadata aligned with updated display name
  if (fields.displayName?.trim()) {
    supabase.auth
      .updateUser({
        data: {
          full_name: fields.displayName.trim(),
          name: fields.displayName.trim(),
        },
      })
      .catch(() => {});
  }

  let claimedCount = 0;
  const { data: claimRes, error: claimErr } = await supabase.rpc('claim_shadow_profiles');
  if (!claimErr && typeof claimRes === 'number') {
    claimedCount = claimRes;
  }

  return { profile: updated, claimedCount };
}

export async function claimShadowProfiles() {
  if (!supabase) return 0;
  const { data, error } = await supabase.rpc('claim_shadow_profiles');
  if (error) {
    if (isSchemaMissingError(error)) throw error;
    return 0;
  }
  return typeof data === 'number' ? data : 0;
}

/**
 * Fetch user's friends & shared expenses (including Phase 3 audit logs when available).
 */
export async function fetchCloudLedger(currentUserId) {
  if (!supabase) throw new Error('Supabase not configured');

  const friendsPromise = supabase
    .from('friends')
    .select('*, linked_profile:profiles!friends_linked_user_id_fkey(display_name, avatar_url, avatar_id, accent_color, upi_id)')
    .eq('owner_id', currentUserId)
    .order('created_at', { ascending: true });

  const expensesWithAuditPromise = supabase
    .from('expenses')
    .select('*, expense_splits(*), expense_audit_logs(*)')
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false });

  let [friendsRes, expensesRes] = await Promise.all([
    friendsPromise,
    expensesWithAuditPromise,
  ]);

  if (friendsRes.error) throw friendsRes.error;

  if (
    expensesRes.error &&
    (expensesRes.error.code === 'PGRST201' ||
      String(expensesRes.error.message || '').toLowerCase().includes('more than one relationship'))
  ) {
    expensesRes = await supabase
      .from('expenses')
      .select('*, expense_splits!expense_splits_expense_id_fkey(*), expense_audit_logs(*)')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });
  }

  // Graceful fallback if Phase 2 tables exist but Phase 3 migration hasn't run yet
  if (expensesRes.error && isSchemaMissingError(expensesRes.error)) {
    let fallbackRes = await supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (
      fallbackRes.error &&
      (fallbackRes.error.code === 'PGRST201' ||
        String(fallbackRes.error.message || '').toLowerCase().includes('more than one relationship'))
    ) {
      fallbackRes = await supabase
        .from('expenses')
        .select('*, expense_splits!expense_splits_expense_id_fkey(*)')
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false });
    }

    if (fallbackRes.error) throw fallbackRes.error;
    return {
      ...mapCloudDataToLedger(currentUserId, friendsRes.data, fallbackRes.data),
      needsPhase3Migration: true,
    };
  }

  if (expensesRes.error) throw expensesRes.error;

  return {
    ...mapCloudDataToLedger(currentUserId, friendsRes.data, expensesRes.data),
    needsPhase3Migration: false,
  };
}

export async function fetchCloudNotifications(currentUserId) {
  if (!supabase || !currentUserId) return [];
  const { data, error } = await supabase
    .from('expense_notifications')
    .select('*')
    .eq('recipient_user_id', currentUserId)
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) {
    if (isSchemaMissingError(error)) return [];
    throw error;
  }
  return (data || []).map(mapCloudNotification);
}

export async function markCloudNotificationRead(notificationId) {
  if (!supabase || !notificationId) return;
  await supabase
    .from('expense_notifications')
    .update({ is_read: true })
    .eq('id', notificationId);
}

export async function markAllCloudNotificationsRead(currentUserId) {
  if (!supabase || !currentUserId) return;
  await supabase
    .from('expense_notifications')
    .update({ is_read: true })
    .eq('recipient_user_id', currentUserId)
    .eq('is_read', false);
}

export async function addCloudFriend(currentUserId, friendInput) {
  if (!supabase) throw new Error('Supabase not configured');
  if (!friendInput?.linkedUserId) {
    throw new Error('Only registered Outlays users can be added.');
  }

  const payload = {
    owner_id: currentUserId,
    name: friendInput.name.trim(),
    contact_value: friendInput.handle.trim(),
    avatar_id: friendInput.avatarId,
    accent_color: friendInput.accentColor,
    linked_user_id: friendInput.linkedUserId,
  };

  const { data, error } = await supabase
    .from('friends')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`${friendInput.name} is already in your friends list.`);
    }
    throw error;
  }
  return {
    id: data.id,
    name: data.name,
    handle: data.contact_value,
    avatarId: data.avatar_id,
    avatarUrl: friendInput.avatarUrl || null,
    accentColor: data.accent_color,
    linkedUserId: data.linked_user_id || null,
    isShadow: !data.linked_user_id,
  };
}

export async function removeCloudFriend(friendId) {
  if (!supabase) throw new Error('Supabase not configured');
  if (!friendId) throw new Error('Friend ID is required');
  const { error } = await supabase
    .from('friends')
    .delete()
    .eq('id', friendId);
  if (error) throw error;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildSaveExpenseRpcPayload(expense) {
  const isEdit = Boolean(expense.id && UUID_REGEX.test(expense.id));
  const paidByIsYou = expense.paidBy === 'you';
  const recipientIsYou =
    expense.type === 'settlement' ? expense.recipientId === 'you' : null;
  const trimmedNote = typeof expense.note === 'string' ? expense.note.trim() : '';

  return {
    p_title: expense.title,
    p_category: expense.category,
    p_expense_type: expense.type,
    p_expense_date: expense.date,
    p_expense_time: expense.time || '12:00 PM',
    p_total_paise: expense.totalPaise,
    p_split_mode: expense.splitMode || 'equal',
    p_paid_by_is_you: paidByIsYou,
    p_paid_by_friend_id: paidByIsYou ? null : expense.paidBy,
    p_recipient_is_you: recipientIsYou,
    p_recipient_friend_id:
      expense.type === 'settlement' && !recipientIsYou ? expense.recipientId : null,
    p_splits: (expense.splits || []).map((s) => ({
      is_you: s.memberId === 'you',
      friend_id: s.memberId === 'you' ? null : s.memberId,
      amount_paise: s.amountPaise,
    })),
    p_expense_id: isEdit ? expense.id : null,
    // Always pass p_note so PostgREST unambiguously selects the 14-arg overload even if a legacy 13-arg overload exists.
    p_note: trimmedNote || null,
  };
}

export async function saveCloudExpense(expense) {
  if (!supabase) throw new Error('Supabase not configured');

  const rpcPayload = buildSaveExpenseRpcPayload(expense);

  let { data, error } = await supabase.rpc('create_expense_with_splits', rpcPayload);
  if (error && isSchemaMissingError(error)) {
    const { p_note: _ignored, ...legacyPayload } = rpcPayload;
    const fallback = await supabase.rpc('create_expense_with_splits', legacyPayload);
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw error;
  return data;
}

export async function saveCloudMyUpiId(userId, upiId) {
  if (!supabase || !userId) return;
  const cleaned = (upiId || '').trim() || null;
  const { error } = await supabase
    .from('profiles')
    .update({ upi_id: cleaned })
    .eq('id', userId);
  if (error) throw error;
}

export async function saveCloudFriendUpiId(friendId, upiId) {
  if (!supabase || !friendId) return;
  const cleaned = (upiId || '').trim() || null;
  const { error } = await supabase
    .from('friends')
    .update({ upi_id: cleaned })
    .eq('id', friendId);
  if (error) throw error;
}

export async function deleteCloudExpense(expenseId) {
  if (!supabase) throw new Error('Supabase not configured');
  const { error: rpcErr } = await supabase.rpc('delete_expense_with_audit', {
    p_expense_id: expenseId,
  });
  if (!rpcErr) return;

  if (isSchemaMissingError(rpcErr)) {
    const { error } = await supabase.from('expenses').delete().eq('id', expenseId);
    if (error) throw error;
    return;
  }
  throw rpcErr;
}

/**
 * Map Supabase `settlement_requests` rows into local ledger actors ('you' vs friendId).
 */
export function mapCloudSettlementRequests(currentUserId, mappedFriends, rows) {
  const friendByLinkedUid = new Map();
  for (const f of mappedFriends || []) {
    if (f.linkedUserId) {
      friendByLinkedUid.set(f.linkedUserId, f.id);
    }
  }

  return (rows || []).map((row) => {
    const otherUid =
      row.initiator_user_id === currentUserId
        ? row.counterparty_user_id
        : row.initiator_user_id;
    const friendId = friendByLinkedUid.get(otherUid) || null;
    const initiatorActor =
      row.initiator_user_id === currentUserId ? 'you' : friendId || row.initiator_user_id;
    const awaitingActor =
      row.counterparty_user_id === currentUserId
        ? 'you'
        : friendId || row.counterparty_user_id;

    return {
      id: row.id,
      friendId,
      initiatorActor,
      awaitingActor,
      payerActor:
        row.payer_user_id === currentUserId ? 'you' : friendId || row.payer_user_id,
      recipientActor:
        row.recipient_user_id === currentUserId ? 'you' : friendId || row.recipient_user_id,
      amountPaise: row.amount_paise,
      method: row.method || 'upi',
      txRef: row.tx_ref || '',
      utr: row.utr || '',
      note: row.note || '',
      status: row.status,
      expenseId: row.expense_id || null,
      sourceExpenseId: row.source_expense_id || null,
      splitMemberId:
        row.split_member_user_id === currentUserId
          ? 'you'
          : row.split_member_user_id
            ? friendByLinkedUid.get(row.split_member_user_id) || null
            : null,
      createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    };
  });
}

export async function fetchCloudSettlementRequests(currentUserId, mappedFriends) {
  if (!supabase || !currentUserId) {
    return { requests: [], needsPhase5Migration: false };
  }
  const { data, error } = await supabase
    .from('settlement_requests')
    .select('*')
    .eq('status', 'PENDING_COUNTERPARTY')
    .order('created_at', { ascending: false });

  if (error) {
    if (isSchemaMissingError(error)) {
      return { requests: [], needsPhase5Migration: true };
    }
    throw error;
  }

  return {
    requests: mapCloudSettlementRequests(currentUserId, mappedFriends, data),
    needsPhase5Migration: false,
  };
}

export async function createCloudSettlementRequest({
  friendId,
  amountPaise,
  method,
  payerIsYou,
  txRef = null,
  utr = null,
  note = null,
  sourceExpenseId = null,
  splitMemberId = null,
}) {
  if (!supabase) throw new Error('Supabase not configured');
  const memberIsYou = splitMemberId === 'you';
  const payload = {
    p_friend_id: friendId,
    p_amount_paise: amountPaise,
    p_method: method,
    p_payer_is_you: payerIsYou,
    p_tx_ref: txRef,
    p_utr: utr,
    p_note: note,
    p_source_expense_id: sourceExpenseId,
    p_split_member_friend_id:
      sourceExpenseId && splitMemberId && !memberIsYou ? splitMemberId : null,
    p_split_member_is_you: sourceExpenseId ? memberIsYou : null,
  };
  let { data, error } = await supabase.rpc('create_settlement_request', payload);
  if (error && isSchemaMissingError(error) && !sourceExpenseId) {
    const legacy = await supabase.rpc('create_settlement_request', {
      p_friend_id: friendId,
      p_amount_paise: amountPaise,
      p_method: method,
      p_payer_is_you: payerIsYou,
      p_tx_ref: txRef,
      p_utr: utr,
      p_note: note,
    });
    data = legacy.data;
    error = legacy.error;
  }
  if (error) throw error;
  return data;
}

export async function fetchMonthlyReminderQuota() {
  if (!supabase) return { used: 0, remaining: 15, limit: 15 };
  const { data, error } = await supabase.rpc('get_monthly_reminder_quota');
  if (error || !data) return { used: 0, remaining: 15, limit: 15 };
  return {
    used: Number(data.used) || 0,
    remaining: Number(data.remaining ?? 15),
    limit: Number(data.limit) || 15,
  };
}

export async function sendCloudSettlementReminder({ friendId, customMessage = '' }) {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('send_settlement_reminder', {
    p_friend_id: friendId,
    p_custom_message: customMessage?.trim() || null,
  });
  if (error) throw error;
  return data;
}

export async function respondCloudSettlementRequest(requestId, decision) {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('respond_settlement_request', {
    p_request_id: requestId,
    p_decision: decision,
  });
  if (error) throw error;
  return data;
}

export async function verifyCloudSharedEntry(expenseId, decision) {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('verify_shared_entry', {
    p_expense_id: expenseId,
    p_decision: decision,
  });
  if (error) throw error;
  return data;
}

export async function settleCloudSplitMember({
  expenseId,
  memberId,
  method = 'upi',
  utr = null,
}) {
  if (!supabase) throw new Error('Supabase not configured');
  const memberIsYou = memberId === 'you';
  const { data, error } = await supabase.rpc('settle_split_member', {
    p_expense_id: expenseId,
    p_member_friend_id: memberIsYou ? null : memberId,
    p_member_is_you: memberIsYou,
    p_method: method,
    p_utr: utr || null,
  });
  if (error) throw error;
  return data;
}
