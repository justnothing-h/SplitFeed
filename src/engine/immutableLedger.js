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

/**
 * Extract first name cleanly for compact story bubbles.
 */
export function getFirstName(fullName, fallback = 'Friend') {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) return fallback;
  return cleaned.split(/\s+/)[0];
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
 * Structural alteration guard:
 * - Solo personal entries: owner may edit or delete.
 * - Shared entries & settlements: NEVER editable in place; once verified they cannot be altered or deleted.
 */
export function getEntryMutationPermissions(expense) {
  if (!expense) {
    return { canEdit: false, canDelete: false, reason: 'Missing entry.' };
  }
  if (expense.type === 'solo') {
    return { canEdit: true, canDelete: true, reason: '' };
  }
  const status = getEntryVerificationStatus(expense);
  if (status === ENTRY_VERIFICATION.VERIFIED || expense.isLocked) {
    return {
      canEdit: false,
      canDelete: false,
      reason: 'Mutually verified entry is immutable and cannot be edited or deleted.',
    };
  }
  return {
    canEdit: false,
    canDelete: false,
    reason: 'Pending entry cannot be edited. Cancel or decline instead.',
  };
}
