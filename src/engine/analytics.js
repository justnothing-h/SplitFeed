import {
  analyzeExpenseForYou,
  computeLedgerSummary,
  formatRupees,
} from './ledger.js';
import { CATEGORIES } from '../data/demoData.js';

/**
 * Extract sorted descending YYYY-MM month keys present in expenses.
 */
export function getAvailableMonths(expenses) {
  const set = new Set();
  for (const exp of expenses) {
    if (exp.date && exp.date.length >= 7) {
      set.add(exp.date.slice(0, 7));
    }
  }
  return [...set].sort((a, b) => b.localeCompare(a));
}

/**
 * Format YYYY-MM into "Nov 2026"
 */
export function formatMonthLabel(monthKey) {
  if (!monthKey || monthKey === 'ALL') return 'All Time';
  const [y, m] = monthKey.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${months[m - 1]} ${y}`;
}

/**
 * Compute Monthly Category Breakdown using strictly YOUR PERSONAL SHARE
 * (paying for friends never distorts your personal budget, and settlements are excluded).
 */
export function computeMonthlyCategoryBreakdown(expenses, monthKey = 'ALL') {
  const totalsByCategory = new Map();
  const countsByCategory = new Map();
  let totalPersonalSpendPaise = 0;

  for (const exp of expenses) {
    if (exp.type === 'settlement') continue;
    if (monthKey !== 'ALL' && (!exp.date || !exp.date.startsWith(monthKey))) {
      continue;
    }

    const { yourSharePaise } = analyzeExpenseForYou(exp);
    if (yourSharePaise <= 0) continue;

    const catId = exp.category || 'FOOD';
    totalPersonalSpendPaise += yourSharePaise;
    totalsByCategory.set(catId, (totalsByCategory.get(catId) || 0) + yourSharePaise);
    countsByCategory.set(catId, (countsByCategory.get(catId) || 0) + 1);
  }

  const rows = [];
  for (const [categoryId, paise] of totalsByCategory.entries()) {
    const meta = CATEGORIES.find((c) => c.id === categoryId) || {
      id: categoryId,
      label: categoryId,
      emoji: '•',
      color: '#E4E4E7',
    };
    const percentage =
      totalPersonalSpendPaise > 0
        ? Math.round((paise / totalPersonalSpendPaise) * 1000) / 10
        : 0;
    rows.push({
      categoryId,
      label: meta.label,
      emoji: meta.emoji,
      color: meta.color,
      paise,
      count: countsByCategory.get(categoryId) || 0,
      percentage,
    });
  }

  rows.sort((a, b) => b.paise - a.paise);

  return {
    monthKey,
    totalPersonalSpendPaise,
    categories: rows,
  };
}

/**
 * Compute Friend Lending / Borrowing Leaderboard using bilateral net standings.
 */
export function computeFriendLeaderboard(friends, expenses) {
  const summary = computeLedgerSummary(friends, expenses);
  const rows = friends.map((friend) => {
    const stats = summary.byFriend[friend.id] || {
      grossReceivablePaise: 0,
      grossPayablePaise: 0,
      netPaise: 0,
      sharedExpenseCount: 0,
    };
    return {
      friend,
      ...stats,
    };
  });

  const owedToYou = rows
    .filter((r) => r.netPaise > 0)
    .sort((a, b) => b.netPaise - a.netPaise);

  const youOwe = rows
    .filter((r) => r.netPaise < 0)
    .sort((a, b) => a.netPaise - b.netPaise); // most negative first

  const settled = rows.filter((r) => r.netPaise === 0);

  return {
    owedToYou,
    youOwe,
    settled,
    summary,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generate RFC-4180 CSV ledger export with exact integer-paise derived rupee figures.
 */
export function generateLedgerCSV(expenses, friendsMap) {
  const headers = [
    'Date',
    'Time',
    'Title',
    'Category',
    'Type',
    'Paid By',
    'Total Bill',
    'Your Share',
    'Net Impact',
    'Split Breakdown',
    'Audit Trail',
  ];

  const sorted = [...expenses].sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const exp of sorted) {
    const analysis = analyzeExpenseForYou(exp);
    const payerName =
      exp.paidBy === 'you' ? 'You' : friendsMap[exp.paidBy]?.name || 'Friend';

    const splitBreakdown =
      exp.type === 'settlement'
        ? `${payerName} -> ${
            exp.recipientId === 'you'
              ? 'You'
              : friendsMap[exp.recipientId]?.name || 'Friend'
          }: ${formatRupees(exp.totalPaise)}`
        : (exp.splits || [])
            .map((s) => {
              const name =
                s.memberId === 'you' ? 'You' : friendsMap[s.memberId]?.name || 'Friend';
              return `${name}: ${formatRupees(s.amountPaise)}`;
            })
            .join(' | ');

    const auditTrail = (exp.auditLogs || [])
      .map((a) => a.summaryText)
      .join(' ; ');

    const row = [
      exp.date,
      exp.time || '',
      exp.title,
      exp.category,
      exp.type,
      payerName,
      formatRupees(exp.totalPaise),
      formatRupees(analysis.yourSharePaise),
      formatRupees(analysis.netImpactPaise, { signed: analysis.netImpactPaise !== 0 }),
      splitBreakdown,
      auditTrail,
    ];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

/**
 * Generate structured JSON ledger backup.
 */
export function generateLedgerJSON(friends, expenses, ledgerSummary) {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      currency: 'INR',
      unit: 'paise (1 INR = 100 paise)',
      summary: {
        myTrueSpendPaise: ledgerSummary.myTrueSpendPaise,
        totalToReceivePaise: ledgerSummary.totalToReceivePaise,
        totalToPayPaise: ledgerSummary.totalToPayPaise,
        overallNetPaise: ledgerSummary.overallNetPaise,
      },
      friends,
      expenses,
    },
    null,
    2
  );
}

const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/;

/**
 * Validate standard Indian UPI VPA format (e.g. name@okaxis, 9811042108@ybl).
 */
export function isValidUpiId(upiId) {
  return UPI_VPA_REGEX.test(String(upiId || '').trim());
}

/**
 * Build a strict NPCI-compliant Indian UPI payment deep link (`upi://pay?...`).
 * Returns empty string if the VPA is missing/invalid or amountPaise <= 0.
 * Uses RFC-3986 `%20` encoding (not `+`) so GPay / PhonePe / Paytm parse it cleanly.
 */
export function buildUpiDeepLink({ upiId, payeeName, amountPaise, note }) {
  const cleanVpa = String(upiId || '').trim();
  const safeAmount = Math.max(0, Math.round(amountPaise || 0));
  if (!isValidUpiId(cleanVpa) || safeAmount <= 0) return '';

  const amountRupees = (safeAmount / 100).toFixed(2);
  const cleanName = String(payeeName || 'SplitFeed Friend').trim().slice(0, 48);
  const cleanNote = String(note || 'SplitFeed Settlement').trim().slice(0, 64);

  return [
    `pa=${encodeURIComponent(cleanVpa)}`,
    `pn=${encodeURIComponent(cleanName)}`,
    `am=${amountRupees}`,
    `cu=INR`,
    `tn=${encodeURIComponent(cleanNote)}`,
  ].join('&').replace(/^/, 'upi://pay?');
}

/**
 * Only the creditor (netPaise > 0 — the person who fronted/paid the split money)
 * can settle via Cash. Debtors (netPaise < 0) cannot self-clear via Cash.
 */
export function canSettleCash(netPaise) {
  return Number(netPaise || 0) > 0;
}

/**
 * Settlement verification & authorization gate:
 * - Cash settlement ownership belongs solely to the person being paid (`netPaise > 0`),
 *   and still requires explicit confirmation that cash payment is completely done.
 * - UPI / QR settlements are blocked until valid VPA exists AND payment status
 *   is explicitly confirmed as successful (`upiConfirmed === true`).
 */
export function evaluateSettlementGate({
  method,
  netPaise,
  settlePaise,
  upiId,
  upiConfirmed,
  cashConfirmed,
}) {
  const absNet = Math.abs(netPaise || 0);
  if (absNet <= 0 || !settlePaise || settlePaise <= 0 || settlePaise > absNet) {
    return {
      allowed: false,
      reason: 'Enter a valid settlement amount within the outstanding balance.',
    };
  }

  if (method === 'cash') {
    if (!canSettleCash(netPaise)) {
      return {
        allowed: false,
        reason: 'Ownership of a cash payment belongs solely to the person being paid.',
      };
    }
    if (!cashConfirmed) {
      return {
        allowed: false,
        reason: 'One-tap settlement is blocked until cash receipt is confirmed as completely done.',
      };
    }
    return { allowed: true, reason: '' };
  }

  if (method === 'upi') {
    if (!isValidUpiId(upiId)) {
      return {
        allowed: false,
        reason: 'Valid UPI ID & QR code required before settling via UPI.',
      };
    }
    if (!upiConfirmed) {
      return {
        allowed: false,
        reason: 'One-tap settlement is blocked until UPI / QR payment status is confirmed successful.',
      };
    }
    return { allowed: true, reason: '' };
  }

  return { allowed: false, reason: 'Unsupported settlement method.' };
}
