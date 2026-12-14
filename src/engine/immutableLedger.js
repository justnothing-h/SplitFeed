/**
 * Outlays Immutable & Mutual-Verification Ledger Invariants
 * Prevents silent tampering or one-sided alteration of shared financial entries.
 */

export const ENTRY_VERIFICATION = Object.freeze({
  PENDING: 'pending',
  VERIFIED: 'verified',
  REJECTED: 'rejected',
  VOIDED: 'voided',
});

import { analyzeExpenseForYou, sortExpensesNewestFirst } from './ledger.js';

export const MONTHLY_REMINDER_LIMIT = 15;

/**
 * Extract first name cleanly for compact story bubbles.
 */
export function getFirstName(fullName, fallback = 'Friend') {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) return fallback;
  return cleaned.split(/\s+/)[0];
}

/**
 * Sort story nodes by balance magnitude descending (largest rupee amount first).
 */
export function sortFriendsByBalanceAmount(friends, byFriendMap = {}) {
  return [...(friends || [])].sort((a, b) => {
    const netA = byFriendMap[a.id]?.netPaise ?? 0;
    const netB = byFriendMap[b.id]?.netPaise ?? 0;
    const absDiff = Math.abs(netB) - Math.abs(netA);
    if (absDiff !== 0) return absDiff;
    if (netB !== netA) return netB - netA;
    return getFirstName(a.name).localeCompare(getFirstName(b.name));
  });
}

/**
 * True when an entry is a settlement or every non-payer split member is settled.
 */
export function isExpenseFullySettled(expense) {
  if (!expense) return false;
  if (expense.type === 'settlement') return true;
  if (expense.type !== 'split') return false;
  const nonPayerSplits = (expense.splits || []).filter(
    (s) => s.memberId !== expense.paidBy && (s.amountPaise || 0) > 0
  );
  return nonPayerSplits.length > 0 && nonPayerSplits.every((s) => Boolean(s.isSettled));
}

/**
 * Filter entries for a friend's Story drawer:
 * Only entries where payer is either 'you' (involving this friend) or the friend itself.
 * Entries where a third party paid are excluded from this friend's story.
 */
export function filterStoryEntriesForFriend(expenses, friendId) {
  if (!Array.isArray(expenses) || !friendId) return [];
  return [...expenses]
    .filter((exp) => {
      if (exp.type === 'settlement') {
        return (
          (exp.paidBy === 'you' && exp.recipientId === friendId) ||
          (exp.paidBy === friendId && exp.recipientId === 'you')
        );
      }
      if (exp.paidBy === friendId) {
        return true;
      }
      if (exp.paidBy === 'you') {
        return (exp.splits || []).some((s) => s.memberId === friendId);
      }
      return false;
    })
    .sort((a, b) => {
      if ((b.date || '') !== (a.date || '')) return (b.date || '').localeCompare(a.date || '');
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
}

/**
 * Filter and consistently sort expense feed entries across All, Pending, Split, Solo, and Settled.
 */
export function filterAndSortFeedExpenses({
  expenses = [],
  filterType = 'ALL',
  showSettledExpenses = false,
  searchQuery = '',
  friendsMap = {},
}) {
  const q = String(searchQuery || '').trim().toLowerCase();
  const filtered = (expenses || []).filter((exp) => {
    const analysis = analyzeExpenseForYou(exp);
    const isSettled = exp.type === 'settlement' || isExpenseFullySettled(exp);

    if (filterType === 'SETTLED') {
      if (!isSettled) return false;
    } else if (filterType === 'SOLO') {
      if (analysis.kind !== 'solo') return false;
    } else if (filterType === 'SPLIT') {
      if (analysis.kind !== 'split') return false;
      if (!showSettledExpenses && isSettled) return false;
    } else if (filterType === 'PENDING') {
      const isPendingSplit = exp.type === 'split' && !isSettled;
      if (exp.verificationStatus !== ENTRY_VERIFICATION.PENDING && !isPendingSplit) {
        return false;
      }
    } else {
      // ALL: hide settled entries unless nav-bar Settled toggle is turned ON
      if (!showSettledExpenses && isSettled) return false;
    }

    if (!q) return true;
    const titleMatch = (exp.title || '').toLowerCase().includes(q);
    const catMatch = (exp.category || '').toLowerCase().includes(q);
    const payerName =
      exp.paidBy === 'you' ? 'you' : (friendsMap[exp.paidBy]?.name || '').toLowerCase();
    const splitFriendMatch = (exp.splits || []).some((s) =>
      (friendsMap[s.memberId]?.name || '').toLowerCase().includes(q)
    );
    return titleMatch || catMatch || payerName.includes(q) || splitFriendMatch;
  });

  return sortExpensesNewestFirst(filtered);
}

/**
 * Validate YYYY-MM-DD against today's local date so future-dated entries are rejected.
 */
export function validateNotFutureDateISO(dateStr, todayStr) {
  const cleaned = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return { valid: false, isFuture: false, reason: 'Enter a valid date.' };
  }
  const [y, m, d] = cleaned.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return { valid: false, isFuture: false, reason: 'Enter a valid calendar date.' };
  }
  if (todayStr && cleaned > todayStr) {
    return {
      valid: false,
      isFuture: true,
      reason: 'Future dates are not accepted for expenses or splits.',
    };
  }
  return { valid: true, isFuture: false, reason: '' };
}

/**
 * Deterministic canonical FNV-1a 64-bit integrity fingerprint for an entry.
 * Any post-verification tampering of title, totalPaise, payer, recipient, or splits alters the digest.
 */
export function computeEntryIntegrityHash(entry) {
  if (!entry) return '';
  const sortedSplits = [...(entry.splits || [])]
    .map((s) => `${s.memberId}:${Math.round(Number(s.amountPaise) || 0)}`)
    .sort()
    .join('|');

  const payload = [
    entry.type || 'solo',
    String(entry.title || '').trim(),
    Math.round(Number(entry.totalPaise) || 0),
    entry.paidBy || 'you',
    entry.recipientId || '',
    sortedSplits,
    entry.date || '',
  ].join('::');

  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 255);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `OL-${partA}${partB}`.toUpperCase();
}

/**
 * True when a specific split participant has verified their share on the entry.
 */
export function hasMemberVerifiedShare(expense, memberId, isShadow = false) {
  if (!expense || !memberId) return false;
  const status = getEntryVerificationStatus(expense);
  if (status === ENTRY_VERIFICATION.REJECTED || status === ENTRY_VERIFICATION.VOIDED) {
    return false;
  }
  const verifiedIds = Array.isArray(expense.verifiedByPartyIds)
    ? expense.verifiedByPartyIds
    : [];
  if (verifiedIds.includes(memberId)) return true;

  const awaitingIds = Array.isArray(expense.awaitingPartyIds)
    ? expense.awaitingPartyIds
    : [];
  if (awaitingIds.includes(memberId)) return false;

  if (status === ENTRY_VERIFICATION.VERIFIED && !isShadow) {
    return true;
  }
  return false;
}

/**
 * Reconcile original split expenses after an overall friend settlement so settled shares
 * on the original logs are marked settled (`isSettled: true`) and annotated in auditLogs.
 * Should be called with the updated `expenses` array INCLUDING the new settlement entry.
 */
export function reconcileSettledSplitsForFriend({
  expenses,
  friendId,
  payerActor,
  recipientActor,
  amountPaise,
  summaryText = '',
  settledAt = Date.now(),
  settlementId = null,
}) {
  if (!Array.isArray(expenses) || !friendId || !amountPaise) return expenses || [];

  // Compute post-settlement net balance between 'you' and friendId across verified entries
  let netBetweenYouAndFriend = 0;
  for (const exp of expenses) {
    if (!countsTowardBalance(exp)) continue;
    if (exp.type === 'settlement') {
      if (exp.paidBy === 'you' && exp.recipientId === friendId) {
        netBetweenYouAndFriend += exp.totalPaise || 0;
      } else if (exp.paidBy === friendId && exp.recipientId === 'you') {
        netBetweenYouAndFriend -= exp.totalPaise || 0;
      }
      continue;
    }
    if (exp.type !== 'split') continue;
    const splits = exp.splits || [];
    if (exp.paidBy === 'you') {
      const fs = splits.find((s) => s.memberId === friendId);
      if (fs) netBetweenYouAndFriend += fs.amountPaise || 0;
    } else if (exp.paidBy === friendId) {
      const ys = splits.find((s) => s.memberId === 'you');
      if (ys) netBetweenYouAndFriend -= ys.amountPaise || 0;
    }
  }

  const fullySquaredUp = netBetweenYouAndFriend === 0;
  const targetDebtor = payerActor; // 'you' or friendId
  const targetCreditor = recipientActor; // friendId or 'you'

  // Sort chronological order (oldest first) for partial FIFO reconciliation
  const sortedIds = [...expenses]
    .filter((e) => e.type === 'split' && countsTowardBalance(e))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((e) => e.id);

  let remaining = amountPaise;
  const settledExpenseUpdates = new Map();

  for (const expId of sortedIds) {
    const exp = expenses.find((e) => e.id === expId);
    if (!exp) continue;

    let changed = false;
    const nextSplits = (exp.splits || []).map((s) => {
      if (s.isSettled || (s.amountPaise || 0) <= 0) return s;

      const isBilateralMatch =
        (exp.paidBy === 'you' && s.memberId === friendId) ||
        (exp.paidBy === friendId && s.memberId === 'you');
      if (!isBilateralMatch) return s;

      if (fullySquaredUp) {
        changed = true;
        return {
          ...s,
          isSettled: true,
          settledAt,
          ...(settlementId ? { settlementExpenseId: settlementId } : {}),
        };
      }

      const isDirectionalMatch =
        exp.paidBy === targetCreditor && s.memberId === targetDebtor;
      if (isDirectionalMatch && s.amountPaise <= remaining) {
        remaining -= s.amountPaise;
        changed = true;
        return {
          ...s,
          isSettled: true,
          settledAt,
          ...(settlementId ? { settlementExpenseId: settlementId } : {}),
        };
      }
      return s;
    });

    if (changed) {
      const nextAuditLogs = summaryText
        ? [
            ...(exp.auditLogs || []),
            {
              id: `aud-settle-${settledAt}-${exp.id}`,
              action: 'settled',
              actorName: targetDebtor === 'you' ? 'You' : 'Friend',
              summaryText,
              newTotalPaise: amountPaise,
              createdAt: settledAt,
            },
          ]
        : exp.auditLogs || [];

      settledExpenseUpdates.set(exp.id, {
        ...exp,
        splits: nextSplits,
        auditLogs: nextAuditLogs,
      });
    }
  }

  if (settledExpenseUpdates.size === 0) return expenses;
  return expenses.map((exp) => settledExpenseUpdates.get(exp.id) || exp);
}

/**
 * Remove an expense while also removing or reducing any linked settlement entries
 * covering its already-settled split shares, so deleting a settled split never swings
 * the remaining net balance in reverse.
 */
export function deleteExpenseReconcilingSettlements(expenses, expenseId) {
  const list = expenses || [];
  const target = list.find((e) => e.id === expenseId);
  if (!target) return list;

  const deductBySettleId = new Map();
  for (const s of target.splits || []) {
    if (
      s.isSettled &&
      s.settlementExpenseId &&
      s.memberId !== target.paidBy &&
      (s.amountPaise || 0) > 0
    ) {
      deductBySettleId.set(
        s.settlementExpenseId,
        (deductBySettleId.get(s.settlementExpenseId) || 0) + s.amountPaise
      );
    }
  }

  return list
    .filter((e) => e.id !== expenseId)
    .flatMap((e) => {
      if (e.type !== 'settlement' || !deductBySettleId.has(e.id)) return [e];
      const deduct = deductBySettleId.get(e.id);
      if ((e.totalPaise || 0) <= deduct) return [];
      return [{ ...e, totalPaise: e.totalPaise - deduct }];
    });
}

/**
 * Derive verification state for any expense or settlement entry.
 * Legacy/solo entries without an explicit verificationStatus default to VERIFIED.
 */
export function getEntryVerificationStatus(expense) {
  if (!expense) return ENTRY_VERIFICATION.VERIFIED;
  return expense.verificationStatus || ENTRY_VERIFICATION.VERIFIED;
}

/**
 * Only verified entries (or legacy entries without pending status) affect net ledger balances.
 */
export function countsTowardBalance(expense) {
  const status = getEntryVerificationStatus(expense);
  return status === ENTRY_VERIFICATION.VERIFIED;
}

/**
 * Counterparty check: only an actor listed in awaitingPartyIds (and not the initiator)
 * may verify or decline a pending shared entry.
 */
export function canVerifyEntry(expense, actorId = 'you') {
  if (!expense) return false;
  if (getEntryVerificationStatus(expense) !== ENTRY_VERIFICATION.PENDING) {
    return false;
  }
  const awaiting = Array.isArray(expense.awaitingPartyIds) ? expense.awaitingPartyIds : [];
  if (expense.createdBy && expense.createdBy === actorId && !awaiting.includes(actorId)) {
    return false;
  }
  return awaiting.includes(actorId);
}

/**
 * Initiator check: only the creator may cancel a still-pending shared entry before counterparty verifies.
 */
export function canCancelPendingEntry(expense, actorId = 'you') {
  if (!expense) return false;
  if (getEntryVerificationStatus(expense) !== ENTRY_VERIFICATION.PENDING) {
    return false;
  }
  return expense.createdBy === actorId;
}

/**
 * Structural alteration & deletion guard:
 * - Solo personal entries: owner may edit or delete.
 * - Shared split entries: NEVER editable in place (no silent tampering),
 *   but the payer or creator ('you') may delete a mistakenly created split.
 * - Settlements: mutually verified & permanently immutable (no edit, no delete).
 */
export function getEntryMutationPermissions(expense, actorId = 'you') {
  if (!expense) {
    return { canEdit: false, canDelete: false, reason: 'Missing entry.' };
  }
  if (expense.type === 'solo') {
    return { canEdit: true, canDelete: true, reason: '' };
  }
  if (expense.type === 'split') {
    const isPayerOrOwner =
      expense.paidBy === actorId || expense.createdBy === actorId;
    return {
      canEdit: false,
      canDelete: isPayerOrOwner,
      reason: isPayerOrOwner
        ? 'Shared splits cannot be edited in place, but payer/owner can delete.'
        : 'Only the payer or creator can delete a split entry.',
    };
  }
  return {
    canEdit: false,
    canDelete: false,
    reason: 'Mutually verified settlement is immutable and cannot be edited or deleted.',
  };
}
