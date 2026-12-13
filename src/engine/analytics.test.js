import { describe, it, expect } from 'vitest';
import {
  computeMonthlyCategoryBreakdown,
  computeFriendLeaderboard,
  generateLedgerCSV,
  buildUpiDeepLink,
  isValidUpiId,
  canSettleCash,
  evaluateSettlementGate,
  getAvailableMonths,
} from './analytics.js';
import { generateHomepageLedgerPDF } from './pdfExport.js';

describe('SplitFeed Phase 4 Analytics & Export Engine', () => {
  const friends = [
    { id: 'ashwani', name: 'Ashwani' },
    { id: 'amit', name: 'Amit' },
    { id: 'siddh', name: 'Siddh S.' },
  ];

  const expenses = [
    {
      id: 'e1',
      title: 'Waffles',
      category: 'FOOD',
      type: 'split',
      date: '2026-11-28',
      time: '08:00 PM',
      paidBy: 'you',
      totalPaise: 30000, // You paid ₹300, your share is ONLY ₹100
      splits: [
        { memberId: 'you', amountPaise: 10000 },
        { memberId: 'ashwani', amountPaise: 10000 },
        { memberId: 'siddh', amountPaise: 10000 },
      ],
    },
    {
      id: 'e2',
      title: 'Chai',
      category: 'CHAI',
      type: 'split',
      date: '2026-11-15',
      time: '05:00 PM',
      paidBy: 'amit',
      totalPaise: 6000, // Amit paid ₹60, your share ₹30
      splits: [
        { memberId: 'you', amountPaise: 3000 },
        { memberId: 'amit', amountPaise: 3000 },
      ],
    },
    {
      id: 'e3',
      title: 'Siddh Settled',
      category: 'SETTLED',
      type: 'settlement',
      date: '2026-11-29',
      time: '09:00 PM',
      paidBy: 'siddh',
      recipientId: 'you',
      totalPaise: 10000, // Settlement must NOT count in True Spend
      splits: [],
    },
    {
      id: 'e4',
      title: 'Keyboard',
      category: 'TECH',
      type: 'solo',
      date: '2026-10-20',
      time: '02:00 PM',
      paidBy: 'you',
      totalPaise: 20000,
      splits: [{ memberId: 'you', amountPaise: 20000 }],
    },
  ];

  it('calculates monthly category breakdown strictly on Your Personal Share and excludes settlements', () => {
    const nov = computeMonthlyCategoryBreakdown(expenses, '2026-11');
    // Nov personal spend = ₹100 (Waffles share) + ₹30 (Chai share) = ₹130 (13000 paise)
    expect(nov.totalPersonalSpendPaise).toBe(13000);
    expect(nov.categories).toHaveLength(2);
    expect(nov.categories[0].categoryId).toBe('FOOD');
    expect(nov.categories[0].paise).toBe(10000);
    expect(nov.categories[1].categoryId).toBe('CHAI');
    expect(nov.categories[1].paise).toBe(3000);

    const months = getAvailableMonths(expenses);
    expect(months).toEqual(['2026-11', '2026-10']);
  });

  it('computes friend leaderboard separating receivables, payables, and settled', () => {
    const lb = computeFriendLeaderboard(friends, expenses);
    expect(lb.owedToYou.map((r) => r.friend.id)).toEqual(['ashwani']);
    expect(lb.owedToYou[0].netPaise).toBe(10000);
    expect(lb.youOwe.map((r) => r.friend.id)).toEqual(['amit']);
    expect(lb.youOwe[0].netPaise).toBe(-3000);
    expect(lb.settled.map((r) => r.friend.id)).toEqual(['siddh']);
  });

  it('exports valid CSV rows and builds UPI deep links accurately', () => {
    const csv = generateLedgerCSV(expenses, {
      ashwani: friends[0],
      amit: friends[1],
      siddh: friends[2],
    });
    expect(csv).toContain('Date,Time,Title,Category,Type');
    expect(csv).toContain('Waffles,FOOD,split,You,₹300,₹100,+₹200');

    const upi = buildUpiDeepLink({
      upiId: 'amit@okaxis',
      payeeName: 'Amit Kumar',
      amountPaise: 3050,
      note: 'Chai settle',
    });
    expect(upi).toContain('upi://pay?');
    expect(upi).toContain('pa=amit%40okaxis');
    expect(upi).toContain('pn=Amit%20Kumar');
    expect(upi).toContain('tn=Chai%20settle');
    expect(upi).toContain('am=30.50');
    expect(upi).toContain('cu=INR');

    expect(isValidUpiId('amit@okaxis')).toBe(true);
    expect(isValidUpiId('invalid-vpa')).toBe(false);
    expect(
      buildUpiDeepLink({ upiId: '', payeeName: 'Amit', amountPaise: 1000 })
    ).toBe('');
  });

  it('blocks unconfirmed UPI/QR settlements and restricts Cash settlement to who paid the split', () => {
    // Only creditor (netPaise > 0) can mark Cash received
    expect(canSettleCash(10000)).toBe(true);
    expect(canSettleCash(-10000)).toBe(false);
    expect(canSettleCash(0)).toBe(false);

    // Cash blocked when you owe friend (ownership belongs to payee only)
    expect(
      evaluateSettlementGate({
        method: 'cash',
        netPaise: -5000,
        settlePaise: 5000,
        cashConfirmed: true,
      }).allowed
    ).toBe(false);

    // Cash blocked even for payee until payment is confirmed completely done
    expect(
      evaluateSettlementGate({
        method: 'cash',
        netPaise: 5000,
        settlePaise: 5000,
        cashConfirmed: false,
      }).allowed
    ).toBe(false);

    // Cash allowed when friend owes you AND cash receipt confirmed completely done
    expect(
      evaluateSettlementGate({
        method: 'cash',
        netPaise: 5000,
        settlePaise: 5000,
        cashConfirmed: true,
      }).allowed
    ).toBe(true);

    // UPI blocked while PENDING or without trusted server verification
    expect(
      evaluateSettlementGate({
        method: 'upi',
        netPaise: -5000,
        settlePaise: 5000,
        upiId: 'amit@okaxis',
        paymentStatus: 'PENDING',
        providerVerified: false,
      }).allowed
    ).toBe(false);

    // UPI blocked even if client claims SUCCESS without server verification
    expect(
      evaluateSettlementGate({
        method: 'upi',
        netPaise: -5000,
        settlePaise: 5000,
        upiId: 'amit@okaxis',
        paymentStatus: 'SUCCESS',
        providerVerified: false,
      }).allowed
    ).toBe(false);

    // UPI allowed once valid VPA + trusted server verification succeeds
    expect(
      evaluateSettlementGate({
        method: 'upi',
        netPaise: -5000,
        settlePaise: 5000,
        upiId: 'amit@okaxis',
        paymentStatus: 'SUCCESS',
        providerVerified: true,
      }).allowed
    ).toBe(true);
  });

  it('exports a valid PDF containing homepage summary and date-grouped entries', () => {
    const friendsMap = {
      ashwani: { id: 'ashwani', name: 'Ashwani' },
      siddh: { id: 'siddh', name: 'Siddh S.' },
    };
    const pdfBytes = generateHomepageLedgerPDF({
      expenses,
      friendsMap,
      ledgerSummary: {
        myTrueSpendPaise: 15000,
        totalToReceivePaise: 20000,
        totalToPayPaise: 0,
        overallNetPaise: 20000,
      },
      userName: 'Harshit',
      exportedDate: '2026-12-13',
    });

    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText.trim().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('Outlays Ledger');
    expect(pdfText).toContain('SPENT');
    expect(pdfText).toContain('OWED');
    expect(pdfText).toContain('YOU OWE');
    expect(pdfText).toContain('Waffles');
    expect(pdfText).toContain('28 Nov 2026');
  });
});
