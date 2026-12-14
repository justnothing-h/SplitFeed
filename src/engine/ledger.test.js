import { describe, it, expect } from 'vitest';
import {
  rupeesToPaise,
  formatRupees,
  splitEquallyPaise,
  splitByPercentagePaise,
  validateExactSplits,
  recalculateExactSplitsAfterEdit,
  computeLedgerSummary,
  findPotentialDuplicate,
  isDateOlderThanDays,
} from './ledger.js';

describe('SplitFeed Integer Paise Engine', () => {
  it('parses rupees to integer paise without floating point drift', () => {
    expect(rupeesToPaise('19.99')).toBe(1999);
    expect(rupeesToPaise('120.5')).toBe(12050);
    expect(rupeesToPaise('1,200')).toBe(120000);
    expect(rupeesToPaise('₹495')).toBe(49500);
    expect(rupeesToPaise('.75')).toBe(75);
    expect(rupeesToPaise('')).toBe(0);
  });

  it('formats paise cleanly with exact decimals or rounded integers for main UI', () => {
    expect(formatRupees(120000)).toBe('₹1,200');
    expect(formatRupees(3334)).toBe('₹33.34');
    expect(formatRupees(3334, { rounded: true })).toBe('₹33');
    expect(formatRupees(6667, { signed: true, rounded: true })).toBe('+₹67');
    expect(formatRupees(-3333, { signed: true, rounded: true })).toBe('-₹33');
    expect(formatRupees(45000, { signed: true })).toBe('+₹450');
    expect(formatRupees(-20000, { signed: true })).toBe('-₹200');
    expect(formatRupees(0)).toBe('₹0');
  });

  it('distributes deterministic remainder paise on odd equal splits (₹100 / 3)', () => {
    const splits = splitEquallyPaise(10000, ['you', 'ashwani', 'vikash']);
    expect(splits).toEqual([
      { memberId: 'you', amountPaise: 3334 },
      { memberId: 'ashwani', amountPaise: 3333 },
      { memberId: 'vikash', amountPaise: 3333 },
    ]);
    const total = splits.reduce((acc, s) => acc + s.amountPaise, 0);
    expect(total).toBe(10000);
  });

  it('cascades remaining amount equally across unedited participants during exact split entry', () => {
    const participants = ['you', 'f1', 'f2'];
    const step1 = recalculateExactSplitsAfterEdit({
      totalPaise: 10000,
      participantIds: participants,
      currentExactInputs: { you: '33.34', f1: '33.33', f2: '33.33' },
      manuallyEditedMap: {},
      editedMemberId: 'you',
      rawValue: '40',
    });
    expect(step1.exactInputs).toEqual({ you: '40', f1: '30', f2: '30' });

    const step2 = recalculateExactSplitsAfterEdit({
      totalPaise: 10000,
      participantIds: participants,
      currentExactInputs: step1.exactInputs,
      manuallyEditedMap: step1.manuallyEditedMap,
      editedMemberId: 'f1',
      rawValue: '25',
    });
    expect(step2.exactInputs).toEqual({ you: '40', f1: '25', f2: '35' });
  });

  it('splits by percentage using Hamilton largest-remainder method with exact sum', () => {
    const res = splitByPercentagePaise(10001, ['you', 'ashwani', 'mahi'], {
      you: 33.34,
      ashwani: 33.33,
      mahi: 33.33,
    });
    expect(res.isValid).toBe(true);
    const total = res.splits.reduce((acc, s) => acc + s.amountPaise, 0);
    expect(total).toBe(10001);
  });

  it('validates exact split sums down to the single paisa', () => {
    const invalid = validateExactSplits(50000, ['you', 'ashwani'], {
      you: 25000,
      ashwani: 24999,
    });
    expect(invalid.isValid).toBe(false);
    expect(invalid.remainingPaise).toBe(1);

    const valid = validateExactSplits(50000, ['you', 'ashwani'], {
      you: 25000,
      ashwani: 25000,
    });
    expect(valid.isValid).toBe(true);
    expect(valid.remainingPaise).toBe(0);
  });

  it('computes bilateral netting, true spend, and settlements accurately', () => {
    const friends = [
      { id: 'ashwani', name: 'Ashwani' },
      { id: 'amit', name: 'Amit' },
      { id: 'siddh', name: 'Siddh S.' },
    ];
    const expenses = [
      // Solo coffee: 150
      {
        id: 'e1',
        type: 'solo',
        paidBy: 'you',
        totalPaise: 15000,
        splits: [{ memberId: 'you', amountPaise: 15000 }],
      },
      // You paid 240 waffles split 3 ways (You 80, Ashwani 80, Siddh 80)
      {
        id: 'e2',
        type: 'split',
        paidBy: 'you',
        totalPaise: 24000,
        splits: [
          { memberId: 'you', amountPaise: 8000 },
          { memberId: 'ashwani', amountPaise: 8000 },
          { memberId: 'siddh', amountPaise: 8000 },
        ],
      },
      // Amit paid 60 chai split 2 ways (You 30, Amit 30)
      {
        id: 'e3',
        type: 'split',
        paidBy: 'amit',
        totalPaise: 6000,
        splits: [
          { memberId: 'you', amountPaise: 3000 },
          { memberId: 'amit', amountPaise: 3000 },
        ],
      },
      // Ashwani paid 100 cab split 2 ways (You 50, Ashwani 50)
      {
        id: 'e4',
        type: 'split',
        paidBy: 'ashwani',
        totalPaise: 10000,
        splits: [
          { memberId: 'you', amountPaise: 5000 },
          { memberId: 'ashwani', amountPaise: 5000 },
        ],
      },
      // Siddh settled his 80 with you
      {
        id: 'e5',
        type: 'settlement',
        paidBy: 'siddh',
        recipientId: 'you',
        totalPaise: 8000,
        splits: [],
      },
    ];

    const summary = computeLedgerSummary(friends, expenses);
    // True Spend = 150 + 80 + 30 + 50 = 310 (settlement excluded)
    expect(summary.myTrueSpendPaise).toBe(31000);
    // Ashwani: grossReceivable 80, grossPayable 50 -> net +30
    expect(summary.byFriend.ashwani.grossReceivablePaise).toBe(8000);
    expect(summary.byFriend.ashwani.grossPayablePaise).toBe(5000);
    expect(summary.byFriend.ashwani.netPaise).toBe(3000);
    // Amit: grossPayable 30 -> net -30
    expect(summary.byFriend.amit.netPaise).toBe(-3000);
    // Siddh: grossReceivable 80, settledFromFriend 80 -> net 0
    expect(summary.byFriend.siddh.netPaise).toBe(0);
    // Totals
    expect(summary.totalToReceivePaise).toBe(3000);
    expect(summary.totalToPayPaise).toBe(3000);
    expect(summary.overallNetPaise).toBe(0);
  });

  it('detects fuzzy duplicate expenses on the same date with overlapping friend & amount', () => {
    const existing = [
      {
        id: 'e1',
        type: 'split',
        date: '2026-11-28',
        totalPaise: 24000,
        category: 'FOOD',
        splits: [
          { memberId: 'you', amountPaise: 12000 },
          { memberId: 'ashwani', amountPaise: 12000 },
        ],
      },
    ];
    const dup = findPotentialDuplicate(
      { date: '2026-11-28', totalPaise: 24000, category: 'FOOD', friendIds: ['ashwani'] },
      existing
    );
    expect(dup?.id).toBe('e1');

    const nonDup = findPotentialDuplicate(
      { date: '2026-11-28', totalPaise: 24000, category: 'FOOD', friendIds: ['amit'] },
      existing
    );
    expect(nonDup).toBeNull();
  });

  it('detects dates strictly older than 7 days for journal collapsing', () => {
    expect(isDateOlderThanDays('2026-12-14', '2026-12-14', 7)).toBe(false);
    expect(isDateOlderThanDays('2026-12-08', '2026-12-14', 7)).toBe(false);
    expect(isDateOlderThanDays('2026-12-07', '2026-12-14', 7)).toBe(false);
    expect(isDateOlderThanDays('2026-12-06', '2026-12-14', 7)).toBe(true);
    expect(isDateOlderThanDays('2026-11-30', '2026-12-14', 7)).toBe(true);
    expect(isDateOlderThanDays('', '2026-12-14', 7)).toBe(false);
  });
});
