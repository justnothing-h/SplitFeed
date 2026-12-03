import { describe, it, expect } from 'vitest';
import { computeLedgerSummary } from './ledger.js';
import {
  ENTRY_VERIFICATION,
  getFirstName,
  computeEntryIntegrityHash,
  canVerifyEntry,
  canCancelPendingEntry,
  getEntryMutationPermissions,
} from './immutableLedger.js';

describe('Outlays Immutable Mutual Verification Engine', () => {
  it('extracts only the first name for compact story bubbles', () => {
    expect(getFirstName('Karttavya Agrawal')).toBe('Karttavya');
    expect(getFirstName('  Harshit Choudhary  ')).toBe('Harshit');
    expect(getFirstName('Ashwani')).toBe('Ashwani');
    expect(getFirstName('')).toBe('Friend');
  });

  it('holds pending shared entries out of balances until both parties verify', () => {
    const friends = [{ id: 'f1', name: 'Karttavya Agrawal' }];
    const pendingSplit = {
      id: 'exp-1',
      title: 'Dinner',
      category: 'FOOD',
      type: 'split',
      date: '2026-12-03',
      paidBy: 'you',
      totalPaise: 50000,
      splits: [
        { memberId: 'you', amountPaise: 25000 },
        { memberId: 'f1', amountPaise: 25000 },
      ],
      verificationStatus: ENTRY_VERIFICATION.PENDING,
      createdBy: 'you',
      awaitingPartyIds: ['f1'],
      isLocked: false,
    };

    const beforeVerify = computeLedgerSummary(friends, [pendingSplit]);
    expect(beforeVerify.byFriend.f1.netPaise).toBe(0);
    expect(beforeVerify.myTrueSpendPaise).toBe(0);

    // Creator cannot self-verify
    expect(canVerifyEntry(pendingSplit, 'you')).toBe(false);
    expect(canVerifyEntry(pendingSplit, 'f1')).toBe(true);
    expect(canCancelPendingEntry(pendingSplit, 'you')).toBe(true);

    const verifiedSplit = {
      ...pendingSplit,
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      awaitingPartyIds: [],
      isLocked: true,
    };

    const afterVerify = computeLedgerSummary(friends, [verifiedSplit]);
    expect(afterVerify.byFriend.f1.netPaise).toBe(25000);
    expect(afterVerify.myTrueSpendPaise).toBe(25000);
  });

  it('blocks editing and deleting verified shared entries while allowing solo edits', () => {
    const solo = {
      id: 'solo-1',
      title: 'Coffee',
      type: 'solo',
      paidBy: 'you',
      totalPaise: 12000,
      splits: [{ memberId: 'you', amountPaise: 12000 }],
    };
    const sharedLocked = {
      id: 'split-1',
      title: 'Cab',
      type: 'split',
      paidBy: 'you',
      totalPaise: 40000,
      splits: [
        { memberId: 'you', amountPaise: 20000 },
        { memberId: 'f1', amountPaise: 20000 },
      ],
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      isLocked: true,
    };

    expect(getEntryMutationPermissions(solo)).toEqual({
      canEdit: true,
      canDelete: true,
      reason: '',
    });
    expect(getEntryMutationPermissions(sharedLocked).canEdit).toBe(false);
    expect(getEntryMutationPermissions(sharedLocked).canDelete).toBe(false);
  });

  it('computes tamper-evident canonical integrity digests that catch any modification', () => {
    const base = {
      type: 'split',
      title: 'Fuel',
      totalPaise: 30000,
      paidBy: 'you',
      date: '2026-12-03',
      splits: [
        { memberId: 'you', amountPaise: 15000 },
        { memberId: 'f1', amountPaise: 15000 },
      ],
    };
    const digest1 = computeEntryIntegrityHash(base);
    const digestSameReordered = computeEntryIntegrityHash({
      ...base,
      splits: [...base.splits].reverse(),
    });
    const digestTampered = computeEntryIntegrityHash({
      ...base,
      totalPaise: 30100,
    });

    expect(digest1).toMatch(/^OL-[0-9A-F]{16}$/);
    expect(digestSameReordered).toBe(digest1);
    expect(digestTampered).not.toBe(digest1);
  });
});
