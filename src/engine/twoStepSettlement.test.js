import { describe, it, expect } from 'vitest';
import {
  SETTLEMENT_REQ_STATUS,
  canInitiateTwoStepSettlement,
  canApproveSettlementRequest,
  canCancelSettlementRequest,
  buildTwoStepApprovalSummary,
} from './twoStepSettlement.js';

describe('SplitFeed Two-Step Mutual Approval Settlement Engine', () => {
  const linkedFriend = { id: 'f1', name: 'Amit', linkedUserId: 'uid-amit' };
  const shadowFriend = { id: 'f2', name: 'Shadow', linkedUserId: null };

  it('requires a valid linked friend in cloud mode and amount within net balance for Step 1', () => {
    expect(
      canInitiateTwoStepSettlement({
        friend: linkedFriend,
        netPaise: -20000,
        settlePaise: 20000,
        method: 'upi',
        isCloudActive: true,
      }).allowed
    ).toBe(true);

    // Shadow friend cannot use two-step approval in Cloud Mode
    expect(
      canInitiateTwoStepSettlement({
        friend: shadowFriend,
        netPaise: -20000,
        settlePaise: 20000,
        method: 'upi',
        isCloudActive: true,
      }).allowed
    ).toBe(false);

    // Over-paying beyond outstanding net balance is blocked
    expect(
      canInitiateTwoStepSettlement({
        friend: linkedFriend,
        netPaise: -20000,
        settlePaise: 25000,
        method: 'upi',
        isCloudActive: true,
      }).allowed
    ).toBe(false);
  });

  it('blocks self-approval by the initiator and allows Step 2 approval ONLY by the other party', () => {
    const req = {
      id: 'req-1',
      initiatorActor: 'you',
      awaitingActor: 'f1',
      status: SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY,
    };

    // Initiator ('you') CANNOT self-approve Step 2
    expect(canApproveSettlementRequest(req, 'you')).toBe(false);
    // Initiator CAN cancel while pending
    expect(canCancelSettlementRequest(req, 'you')).toBe(true);

    // Counterparty ('f1') CAN approve Step 2, CANNOT cancel initiator's request
    expect(canApproveSettlementRequest(req, 'f1')).toBe(true);
    expect(canCancelSettlementRequest(req, 'f1')).toBe(false);

    // Once approved/rejected, neither action is allowed
    const approvedReq = { ...req, status: SETTLEMENT_REQ_STATUS.APPROVED };
    expect(canApproveSettlementRequest(approvedReq, 'f1')).toBe(false);
    expect(canCancelSettlementRequest(approvedReq, 'you')).toBe(false);
  });

  it('formats two-step dual-approval audit trail cleanly', () => {
    const summary = buildTwoStepApprovalSummary({
      initiatorName: 'Harshit',
      approverName: 'Amit',
      formattedAmount: '₹200',
      methodLabel: 'UPI',
      timeLabel: '09:15 AM',
      utr: '433011223344',
    });
    expect(summary).toContain('2-Step Approved (UPI • UTR 433011223344)');
    expect(summary).toContain('Requested by Harshit, approved by Amit (₹200)');
  });
});
