import { describe, it, expect } from 'vitest';
import { computeLedgerSummary } from './ledger.js';
import {
  ENTRY_VERIFICATION,
  getFirstName,
  sortFriendsByBalanceAmount,
  isExpenseFullySettled,
  validateNotFutureDateISO,
  computeEntryIntegrityHash,
  canVerifyEntry,
  canCancelPendingEntry,
  getEntryMutationPermissions,
  hasMemberVerifiedShare,
  reconcileSettledSplitsForFriend,
  deleteExpenseReconcilingSettlements,
  filterStoryEntriesForFriend,
  filterAndSortFeedExpenses,
  MONTHLY_REMINDER_LIMIT,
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

  it('sorts stories by balance magnitude descending and detects per-member split completion', () => {
    const friends = [
      { id: 'f1', name: 'Ashwani' },
      { id: 'f2', name: 'Hriday' },
      { id: 'f3', name: 'Harshit' },
    ];
    const sorted = sortFriendsByBalanceAmount(friends, {
      f1: { netPaise: 0 },
      f2: { netPaise: -5000 },
      f3: { netPaise: 12000 },
    });
    expect(sorted.map((f) => f.id)).toEqual(['f3', 'f2', 'f1']);

    const partialSamosa = {
      type: 'split',
      paidBy: 'you',
      totalPaise: 10000,
      splits: [
        { memberId: 'you', amountPaise: 2000, isSettled: false },
        { memberId: 'f2', amountPaise: 5000, isSettled: false },
        { memberId: 'f3', amountPaise: 3000, isSettled: true },
      ],
    };
    expect(isExpenseFullySettled(partialSamosa)).toBe(false);

    const settledSamosa = {
      ...partialSamosa,
      splits: partialSamosa.splits.map((s) =>
        s.memberId === 'f2' ? { ...s, isSettled: true } : s
      ),
    };
    expect(isExpenseFullySettled(settledSamosa)).toBe(true);
  });

  it('rejects future dates and accepts today or past dates', () => {
    expect(validateNotFutureDateISO('2026-12-04', '2026-12-03')).toMatchObject({
      valid: false,
      isFuture: true,
    });
    expect(validateNotFutureDateISO('2026-12-03', '2026-12-03')).toMatchObject({
      valid: true,
      isFuture: false,
    });
    expect(validateNotFutureDateISO('2026-11-28', '2026-12-03')).toMatchObject({
      valid: true,
      isFuture: false,
    });
  });

  it('allows payer/owner to delete mistaken solo or split entries while locking edits & settlements', () => {
    const solo = {
      id: 'solo-1',
      title: 'Coffee',
      type: 'solo',
      paidBy: 'you',
      totalPaise: 12000,
      splits: [{ memberId: 'you', amountPaise: 12000 }],
    };
    const mySplitLocked = {
      id: 'split-1',
      title: 'Cab',
      type: 'split',
      paidBy: 'you',
      createdBy: 'you',
      totalPaise: 40000,
      splits: [
        { memberId: 'you', amountPaise: 20000 },
        { memberId: 'f1', amountPaise: 20000 },
      ],
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      isLocked: true,
    };
    const friendSplitLocked = {
      ...mySplitLocked,
      id: 'split-2',
      paidBy: 'f1',
      createdBy: 'f1',
    };
    const settlementLocked = {
      id: 'settle-1',
      title: 'Settlement',
      type: 'settlement',
      paidBy: 'you',
      recipientId: 'f1',
      totalPaise: 20000,
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      isLocked: true,
    };

    expect(getEntryMutationPermissions(solo)).toEqual({
      canEdit: true,
      canDelete: true,
      reason: '',
    });
    expect(getEntryMutationPermissions(mySplitLocked, 'you').canEdit).toBe(false);
    expect(getEntryMutationPermissions(mySplitLocked, 'you').canDelete).toBe(true);
    expect(getEntryMutationPermissions(friendSplitLocked, 'you').canDelete).toBe(false);
    expect(getEntryMutationPermissions(settlementLocked, 'you').canEdit).toBe(false);
    expect(getEntryMutationPermissions(settlementLocked, 'you').canDelete).toBe(false);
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

  it('tracks per-person share verification ticks accurately', () => {
    const partialVerified = {
      type: 'split',
      verificationStatus: ENTRY_VERIFICATION.PENDING,
      verifiedByPartyIds: ['you', 'f1'],
      awaitingPartyIds: ['f2'],
    };
    expect(hasMemberVerifiedShare(partialVerified, 'you')).toBe(true);
    expect(hasMemberVerifiedShare(partialVerified, 'f1')).toBe(true);
    expect(hasMemberVerifiedShare(partialVerified, 'f2')).toBe(false);
    expect(hasMemberVerifiedShare(partialVerified, 'shadow1', true)).toBe(false);
  });

  it('marks original split logs settled when bilateral friend settlement squares up balances', () => {
    const origSplit = {
      id: 'exp-10',
      type: 'split',
      title: 'Pizza',
      paidBy: 'you',
      totalPaise: 10000,
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      createdAt: 1000,
      splits: [
        { memberId: 'you', amountPaise: 5000, isSettled: false },
        { memberId: 'f1', amountPaise: 5000, isSettled: false },
      ],
      auditLogs: [],
    };
    const settlement = {
      id: 'settle-10',
      type: 'settlement',
      paidBy: 'f1',
      recipientId: 'you',
      totalPaise: 5000,
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      createdAt: 2000,
      splits: [],
    };
    const updated = reconcileSettledSplitsForFriend({
      expenses: [settlement, origSplit],
      friendId: 'f1',
      payerActor: 'f1',
      recipientActor: 'you',
      amountPaise: 5000,
      summaryText: 'Settled ₹50 (UPI)',
    });
    const reconciledOrig = updated.find((e) => e.id === 'exp-10');
    expect(isExpenseFullySettled(reconciledOrig)).toBe(true);
    expect(reconciledOrig.auditLogs.length).toBe(1);
  });

  it('filters friend story entries strictly to entries paid by you or the friend itself', () => {
    const entries = [
      {
        id: 'paid-by-you',
        type: 'split',
        date: '2026-12-10',
        paidBy: 'you',
        splits: [
          { memberId: 'you', amountPaise: 5000 },
          { memberId: 'f1', amountPaise: 5000 },
        ],
      },
      {
        id: 'paid-by-friend',
        type: 'split',
        date: '2026-12-09',
        paidBy: 'f1',
        splits: [
          { memberId: 'you', amountPaise: 4000 },
          { memberId: 'f1', amountPaise: 4000 },
        ],
      },
      {
        id: 'paid-by-third-party',
        type: 'split',
        date: '2026-12-11',
        paidBy: 'f2',
        splits: [
          { memberId: 'you', amountPaise: 3000 },
          { memberId: 'f1', amountPaise: 3000 },
          { memberId: 'f2', amountPaise: 3000 },
        ],
      },
      {
        id: 'bilateral-settlement',
        type: 'settlement',
        date: '2026-12-12',
        paidBy: 'f1',
        recipientId: 'you',
      },
      {
        id: 'other-settlement',
        type: 'settlement',
        date: '2026-12-12',
        paidBy: 'f2',
        recipientId: 'you',
      },
    ];

    const f1Story = filterStoryEntriesForFriend(entries, 'f1');
    expect(f1Story.map((e) => e.id)).toEqual([
      'bilateral-settlement',
      'paid-by-you',
      'paid-by-friend',
    ]);
    expect(MONTHLY_REMINDER_LIMIT).toBe(15);
  });

  it('filters and sorts All, Pending, Split, Solo, and Settled entries consistently', () => {
    const sample = [
      {
        id: 'old-solo',
        title: 'Metro',
        type: 'solo',
        date: '2026-12-08',
        createdAt: 100,
        paidBy: 'you',
        totalPaise: 4000,
        splits: [{ memberId: 'you', amountPaise: 4000 }],
      },
      {
        id: 'settled-1',
        title: 'Kartavya -> You',
        type: 'settlement',
        date: '2026-12-10',
        createdAt: 200,
        paidBy: 'f1',
        recipientId: 'you',
        totalPaise: 5000,
        splits: [],
      },
      {
        id: 'open-split',
        title: 'Lunch',
        type: 'split',
        date: '2026-12-12',
        createdAt: 300,
        paidBy: 'you',
        totalPaise: 20000,
        verificationStatus: ENTRY_VERIFICATION.PENDING,
        splits: [
          { memberId: 'you', amountPaise: 10000, isSettled: false },
          { memberId: 'f1', amountPaise: 10000, isSettled: false },
        ],
      },
      {
        id: 'settled-split',
        title: 'Snacks',
        type: 'split',
        date: '2026-12-11',
        createdAt: 250,
        paidBy: 'you',
        totalPaise: 10000,
        verificationStatus: ENTRY_VERIFICATION.VERIFIED,
        splits: [
          { memberId: 'you', amountPaise: 5000, isSettled: false },
          { memberId: 'f1', amountPaise: 5000, isSettled: true },
        ],
      },
    ];

    // Default All excludes settled entries and sorts newest first
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'ALL', showSettledExpenses: false }).map(
        (e) => e.id
      )
    ).toEqual(['open-split', 'old-solo']);

    // Show settled toggle includes settled entries sorted in respective dates
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'ALL', showSettledExpenses: true }).map(
        (e) => e.id
      )
    ).toEqual(['open-split', 'settled-split', 'settled-1', 'old-solo']);

    // Settled pill shows strictly settled entries sorted newest first
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'SETTLED' }).map((e) => e.id)
    ).toEqual(['settled-split', 'settled-1']);

    // Pending / Split / Solo pills sort cleanly
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'PENDING' }).map((e) => e.id)
    ).toEqual(['open-split']);
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'SPLIT', showSettledExpenses: true }).map(
        (e) => e.id
      )
    ).toEqual(['open-split', 'settled-split']);
    expect(
      filterAndSortFeedExpenses({ expenses: sample, filterType: 'SOLO' }).map((e) => e.id)
    ).toEqual(['old-solo']);
  });

  it('deletes or decrements linked settlements when deleting a settled expense so balances stay accurate', () => {
    const split1 = {
      id: 'split-1',
      type: 'split',
      title: 'Movie',
      totalPaise: 100000,
      paidBy: 'you',
      date: '2026-12-10',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [
        { memberId: 'you', amountPaise: 50000, isSettled: false, settledAt: null },
        { memberId: 'himanshu', amountPaise: 50000, isSettled: true, settledAt: '2026-12-11T10:00:00Z', settlementExpenseId: 'settle-1' },
      ],
    };
    const settlement1 = {
      id: 'settle-1',
      type: 'settlement',
      title: 'Himanshu settled Movie',
      totalPaise: 50000,
      paidBy: 'himanshu',
      recipientId: 'you',
      date: '2026-12-11',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [],
    };
    const openSplit = {
      id: 'open-1',
      type: 'split',
      title: 'Lunch',
      totalPaise: 40000,
      paidBy: 'you',
      date: '2026-12-12',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [
        { memberId: 'you', amountPaise: 20000, isSettled: false, settledAt: null },
        { memberId: 'himanshu', amountPaise: 20000, isSettled: false, settledAt: null },
      ],
    };

    const friends = [{ id: 'himanshu', name: 'Himanshu Chaturvedi' }];
    const afterSingleDelete = deleteExpenseReconcilingSettlements(
      [split1, settlement1, openSplit],
      'split-1'
    );
    expect(afterSingleDelete.map((e) => e.id)).toEqual(['open-1']);
    const summaryAfterSingle = computeLedgerSummary(friends, afterSingleDelete);
    expect(summaryAfterSingle.byFriend.himanshu.netPaise).toBe(20000);

    // Batch settlement covering two splits: deleting one decrements the settlement total
    const batchSplitA = {
      id: 'batch-a',
      type: 'split',
      title: 'Coffee',
      totalPaise: 60000,
      paidBy: 'you',
      date: '2026-12-09',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [
        { memberId: 'you', amountPaise: 30000, isSettled: false, settledAt: null },
        { memberId: 'himanshu', amountPaise: 30000, isSettled: true, settledAt: '2026-12-11T10:00:00Z', settlementExpenseId: 'settle-batch' },
      ],
    };
    const batchSplitB = {
      id: 'batch-b',
      type: 'split',
      title: 'Dinner',
      totalPaise: 80000,
      paidBy: 'you',
      date: '2026-12-10',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [
        { memberId: 'you', amountPaise: 40000, isSettled: false, settledAt: null },
        { memberId: 'himanshu', amountPaise: 40000, isSettled: true, settledAt: '2026-12-11T10:00:00Z', settlementExpenseId: 'settle-batch' },
      ],
    };
    const batchSettlement = {
      id: 'settle-batch',
      type: 'settlement',
      title: 'Himanshu settled',
      totalPaise: 70000,
      paidBy: 'himanshu',
      recipientId: 'you',
      date: '2026-12-11',
      verificationStatus: ENTRY_VERIFICATION.VERIFIED,
      splits: [],
    };
    const afterBatchDelete = deleteExpenseReconcilingSettlements(
      [batchSplitA, batchSplitB, batchSettlement],
      'batch-a'
    );
    expect(afterBatchDelete.find((e) => e.id === 'settle-batch')?.totalPaise).toBe(40000);
    const summaryAfterBatch = computeLedgerSummary(friends, afterBatchDelete);
    expect(summaryAfterBatch.byFriend.himanshu.netPaise).toBe(0);
  });
});
