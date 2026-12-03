/**
 * Two-Step Mutual Approval Settlement Engine
 *
 * Step 1: Initiator submits settlement request (`PENDING_COUNTERPARTY`). Balance does NOT change yet.
 * Step 2: Counterparty (strictly the OTHER party) approves -> settlement clears ledger balance.
 */

export const SETTLEMENT_REQ_STATUS = Object.freeze({
  PENDING_COUNTERPARTY: 'PENDING_COUNTERPARTY',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
});

/**
 * Validate whether Step 1 of a settlement request can be initiated.
 */
export function canInitiateTwoStepSettlement({
  friend,
  netPaise,
  settlePaise,
  method = 'upi',
  isCloudActive = false,
}) {
  const absNet = Math.abs(netPaise || 0);
  if (!friend || absNet <= 0) {
    return { allowed: false, reason: 'No outstanding balance to settle with this friend.' };
  }
  if (!Number.isInteger(settlePaise) || settlePaise <= 0 || settlePaise > absNet) {
    return {
      allowed: false,
      reason: 'Enter a valid settlement amount within the outstanding balance.',
    };
  }
  if (method !== 'upi' && method !== 'cash') {
    return { allowed: false, reason: 'Select UPI or Cash settlement method.' };
  }
  if (isCloudActive && !friend.linkedUserId) {
    return {
      allowed: false,
      reason: 'Two-step approval requires a registered linked friend account.',
    };
  }
  return { allowed: true, reason: '' };
}

/**
 * Enforce strict dual-party approval: ONLY the awaiting counterparty can approve Step 2.
 * Initiator cannot self-approve their own settlement request.
 */
export function canApproveSettlementRequest(request, actorId = 'you') {
  if (!request || request.status !== SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY) {
    return false;
  }
  if (request.initiatorActor && request.initiatorActor === actorId) {
    return false;
  }
  return request.awaitingActor === actorId;
}

/**
 * Initiator can cancel a pending request before counterparty responds.
 */
export function canCancelSettlementRequest(request, actorId = 'you') {
  if (!request || request.status !== SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY) {
    return false;
  }
  return request.initiatorActor === actorId;
}

/**
 * Build a readable immutable audit summary once both parties approve.
 */
export function buildTwoStepApprovalSummary({
  initiatorName,
  approverName,
  formattedAmount,
  methodLabel,
  timeLabel,
  utr,
}) {
  const utrPart = utr ? ` • UTR ${utr}` : '';
  return `2-Step Approved (${methodLabel}${utrPart}) • Requested by ${initiatorName}, approved by ${approverName} (${formattedAmount}) at ${timeLabel}`;
}
