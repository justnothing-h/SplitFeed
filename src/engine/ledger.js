/**
 * Outlays Integer Paise Financial Engine
 * All currency amounts are stored and computed in integer paise (₹1.00 = 100 paise)
 * to eliminate IEEE-754 floating-point drift.
 */

/**
 * Safely parse a rupee string or number into integer paise.
 * Avoids float multiplication drift by parsing integer and fractional digits directly.
 */
export function rupeesToPaise(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return 0;
    return Math.round(value * 100);
  }
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[₹,\s]/g, '').trim();
  if (!cleaned || !/^\d*(\.\d*)?$/.test(cleaned)) return 0;

  const [wholePart = '0', fracPart = ''] = cleaned.split('.');
  const whole = parseInt(wholePart || '0', 10);
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const frac = parseInt(paddedFrac, 10);

  if (!Number.isFinite(whole) || !Number.isFinite(frac)) return 0;
  return whole * 100 + frac;
}

/**
 * Format integer paise as an Indian Rupee string.
 * @param {number} paise
 * @param {{ signed?: boolean, showZeroSign?: boolean, compact?: boolean, rounded?: boolean }} options
 */
export function formatRupees(paise, options = {}) {
  const { signed = false, showZeroSign = false, compact = false, rounded = false } = options;
  const safePaise = Math.round(Number(paise) || 0);
  const absPaise = Math.abs(safePaise);
  const prefix = compact ? '' : '₹';

  if (rounded) {
    const roundedRupees = Math.round(absPaise / 100);
    const formattedInt = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(roundedRupees);

    if (roundedRupees === 0) {
      return `${showZeroSign ? '+' : ''}${prefix}0`;
    }
    if (signed) {
      return `${safePaise > 0 ? '+' : '-'}${prefix}${formattedInt}`;
    }
    return `${safePaise < 0 ? '-' : ''}${prefix}${formattedInt}`;
  }

  const hasRemainder = absPaise % 100 !== 0;

  const formattedNumber = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasRemainder ? 2 : 0,
    maximumFractionDigits: hasRemainder ? 2 : 0,
  }).format(absPaise / 100);

  if (safePaise === 0) {
    return `${showZeroSign ? '+' : ''}${prefix}0`;
  }
  if (signed) {
    return `${safePaise > 0 ? '+' : '-'}${prefix}${formattedNumber}`;
  }
  return `${safePaise < 0 ? '-' : ''}${prefix}${formattedNumber}`;
}

/**
 * Format paise into plain decimal string suitable for numeric input fields (e.g. "33.34" or "120").
 */
export function paiseToInputString(paise) {
  const safe = Math.max(0, Math.round(Number(paise) || 0));
  if (safe === 0) return '';
  if (safe % 100 === 0) return String(safe / 100);
  return (safe / 100).toFixed(2);
}

/**
 * Deterministic remainder-safe equal split.
 * Splits totalPaise across participantIds so sum(shares) === totalPaise strictly.
 * Remainder paise (0..n-1) are distributed +1 paisa to the first participants in order.
 */
export function splitEquallyPaise(totalPaise, participantIds) {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  if (!participantIds || participantIds.length === 0) return [];

  const n = participantIds.length;
  const base = Math.floor(safeTotal / n);
  const remainder = safeTotal % n;

  return participantIds.map((memberId, idx) => ({
    memberId,
    amountPaise: base + (idx < remainder ? 1 : 0),
  }));
}

/**
 * Seed exact ₹ input values equally across participants by default, and as each candidate
 * amount is edited manually, automatically split the remaining balance equally among all
 * unedited candidates.
 */
export function recalculateExactSplitsAfterEdit({
  totalPaise,
  participantIds,
  currentExactInputs = {},
  manuallyEditedMap = {},
  editedMemberId,
  rawValue,
}) {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  const nextInputs = { ...currentExactInputs, [editedMemberId]: rawValue };
  const nextEditedMap = { ...manuallyEditedMap, [editedMemberId]: true };

  const uneditedIds = participantIds.filter((id) => !nextEditedMap[id]);
  if (uneditedIds.length > 0) {
    let editedSumPaise = 0;
    for (const id of participantIds) {
      if (nextEditedMap[id]) {
        editedSumPaise += rupeesToPaise(nextInputs[id] || '0');
      }
    }
    const remainingPaise = Math.max(0, safeTotal - editedSumPaise);
    const distributed = splitEquallyPaise(remainingPaise, uneditedIds);
    for (const item of distributed) {
      nextInputs[item.memberId] =
        item.amountPaise === 0 ? '0' : paiseToInputString(item.amountPaise);
    }
  }

  return {
    exactInputs: nextInputs,
    manuallyEditedMap: nextEditedMap,
  };
}

/**
 * Deterministic Largest Remainder (Hamilton) percentage split.
 * percentagesMap: Record<memberId, number | string> summing to 100.
 * Converts percentages to integer basis points (100% = 10000 bps) so sum(shares) === totalPaise strictly.
 */
export function splitByPercentagePaise(totalPaise, participantIds, percentagesMap) {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  if (!participantIds || participantIds.length === 0) {
    return { splits: [], totalBps: 0, isValid: false };
  }

  const items = participantIds.map((memberId, index) => {
    const raw = Number(percentagesMap[memberId] ?? 0);
    const bps = Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) : 0;
    const numerator = safeTotal * bps;
    const floorPaise = Math.floor(numerator / 10000);
    const remainderNumerator = numerator % 10000;
    return {
      memberId,
      index,
      bps,
      amountPaise: floorPaise,
      remainderNumerator,
    };
  });

  const totalBps = items.reduce((acc, item) => acc + item.bps, 0);
  const allocated = items.reduce((acc, item) => acc + item.amountPaise, 0);
  const leftoverPaise = Math.max(0, safeTotal - allocated);

  // Distribute leftover paise deterministically by largest remainder, tie-break by index
  const sortedForRemainder = [...items].sort((a, b) => {
    if (b.remainderNumerator !== a.remainderNumerator) {
      return b.remainderNumerator - a.remainderNumerator;
    }
    return a.index - b.index;
  });

  for (let i = 0; i < leftoverPaise && i < sortedForRemainder.length; i++) {
    sortedForRemainder[i].amountPaise += 1;
  }

  return {
    splits: items.map(({ memberId, amountPaise }) => ({ memberId, amountPaise })),
    totalBps,
    isValid: totalBps === 10000,
  };
}

/**
 * Validate exact split amounts in paise against totalPaise.
 */
export function validateExactSplits(totalPaise, participantIds, exactPaiseMap) {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  const splits = participantIds.map((memberId) => ({
    memberId,
    amountPaise: Math.max(0, Math.round(exactPaiseMap[memberId] ?? 0)),
  }));
  const sumPaise = splits.reduce((acc, s) => acc + s.amountPaise, 0);
  const remainingPaise = safeTotal - sumPaise;
  return {
    splits,
    sumPaise,
    remainingPaise,
    isValid: safeTotal > 0 && remainingPaise === 0,
  };
}

/**
 * Compute per-expense perspective for "you":
 * - yourSharePaise: how much of this expense belongs to your personal consumption
 * - netImpactPaise: +amount if you lent to others, -amount if you borrowed from payer, 0 if solo or settled
 * - kind: 'solo' | 'split' | 'settlement'
 */
export function analyzeExpenseForYou(expense) {
  if (!expense) {
    return { yourSharePaise: 0, netImpactPaise: 0, kind: 'solo' };
  }

  if (expense.type === 'settlement') {
    // Settlement transfers money between You and a friend; does NOT count as personal spend
    const signedTransfer =
      expense.paidBy === 'you' ? expense.totalPaise : -expense.totalPaise;
    return {
      yourSharePaise: 0,
      netImpactPaise: signedTransfer,
      kind: 'settlement',
    };
  }

  const splits = expense.splits || [];
  const yourSplit = splits.find((s) => s.memberId === 'you');
  const yourSharePaise = yourSplit ? yourSplit.amountPaise : 0;

  const isSolo =
    expense.type === 'solo' ||
    (expense.paidBy === 'you' &&
      splits.every((s) => s.memberId === 'you'));

  if (isSolo) {
    return {
      yourSharePaise: expense.totalPaise,
      netImpactPaise: 0,
      kind: 'solo',
    };
  }

  if (expense.paidBy === 'you') {
    // You paid totalPaise, your personal consumption is yourSharePaise -> lent = total - yourShare
    const lentPaise = expense.totalPaise - yourSharePaise;
    return {
      yourSharePaise,
      netImpactPaise: lentPaise,
      kind: 'split',
    };
  }

  // A friend paid; you owe that friend yourSharePaise
  return {
    yourSharePaise,
    netImpactPaise: -yourSharePaise,
    kind: 'split',
  };
}

/**
 * Compute full bilateral ledger across all friends and overall metrics.
 * Guarantees exact integer paise reconciliation.
 */
export function computeLedgerSummary(friends, expenses) {
  const friendMap = new Map();
  for (const friend of friends) {
    friendMap.set(friend.id, {
      friendId: friend.id,
      grossReceivablePaise: 0, // Friends owe you from split bills
      grossPayablePaise: 0, // You owe friend from split bills
      settledFromFriendPaise: 0, // Settlements friend paid you
      settledToFriendPaise: 0, // Settlements you paid friend
      netPaise: 0, // Positive = they owe you; Negative = you owe them
      sharedExpenseCount: 0,
    });
  }

  let myTrueSpendPaise = 0;

  for (const expense of expenses) {
    if (
      expense?.verificationStatus &&
      expense.verificationStatus !== 'verified'
    ) {
      continue;
    }

    if (expense.type === 'settlement') {
      const targetFriendId =
        expense.paidBy === 'you' ? expense.recipientId : expense.paidBy;
      const entry = friendMap.get(targetFriendId);
      if (entry) {
        if (expense.paidBy === 'you') {
          entry.settledToFriendPaise += expense.totalPaise;
        } else {
          entry.settledFromFriendPaise += expense.totalPaise;
        }
        entry.sharedExpenseCount += 1;
      }
      continue;
    }

    const analysis = analyzeExpenseForYou(expense);
    myTrueSpendPaise += analysis.yourSharePaise;

    if (analysis.kind === 'solo') continue;

    const splits = expense.splits || [];
    if (expense.paidBy === 'you') {
      for (const split of splits) {
        if (split.memberId === 'you') continue;
        const entry = friendMap.get(split.memberId);
        if (entry) {
          entry.grossReceivablePaise += split.amountPaise;
          entry.sharedExpenseCount += 1;
        }
      }
    } else {
      const payerEntry = friendMap.get(expense.paidBy);
      const yourSplit = splits.find((s) => s.memberId === 'you');
      if (payerEntry) {
        if (yourSplit && yourSplit.amountPaise > 0) {
          payerEntry.grossPayablePaise += yourSplit.amountPaise;
        }
        payerEntry.sharedExpenseCount += 1;
      }
    }
  }

  let totalToReceivePaise = 0;
  let totalToPayPaise = 0;

  for (const entry of friendMap.values()) {
    entry.netPaise =
      entry.grossReceivablePaise -
      entry.grossPayablePaise -
      entry.settledFromFriendPaise +
      entry.settledToFriendPaise;

    if (entry.netPaise > 0) {
      totalToReceivePaise += entry.netPaise;
    } else if (entry.netPaise < 0) {
      totalToPayPaise += Math.abs(entry.netPaise);
    }
  }

  return {
    myTrueSpendPaise,
    totalToReceivePaise,
    totalToPayPaise,
    overallNetPaise: totalToReceivePaise - totalToPayPaise,
    byFriend: Object.fromEntries(friendMap),
  };
}

/**
 * Sort expenses consistently newest-first by date, createdAt, time, and id.
 */
export function sortExpensesNewestFirst(expenses) {
  return [...(expenses || [])].sort((a, b) => {
    const dA = a?.date || '';
    const dB = b?.date || '';
    if (dB !== dA) return dB.localeCompare(dA);
    const cDiff = (Number(b?.createdAt) || 0) - (Number(a?.createdAt) || 0);
    if (cDiff !== 0) return cDiff;
    const tDiff = String(b?.time || '').localeCompare(String(a?.time || ''));
    if (tDiff !== 0) return tDiff;
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
}

/**
 * Group expenses by YYYY-MM-DD in reverse chronological order and compute each day's True Spend.
 */
export function groupExpensesByDate(expenses) {
  const sorted = sortExpensesNewestFirst(expenses);

  const groups = [];
  const groupIndex = new Map();

  for (const expense of sorted) {
    const dateKey = expense.date;
    if (!groupIndex.has(dateKey)) {
      const group = {
        date: dateKey,
        dayTrueSpendPaise: 0,
        items: [],
      };
      groupIndex.set(dateKey, group);
      groups.push(group);
    }
    const group = groupIndex.get(dateKey);
    group.items.push(expense);
    if (!expense?.verificationStatus || expense.verificationStatus === 'verified') {
      const { yourSharePaise } = analyzeExpenseForYou(expense);
      group.dayTrueSpendPaise += yourSharePaise;
    }
  }

  return groups;
}

/**
 * Fuzzy duplicate detector: flags if an expense on the same date has the exact same totalPaise
 * and shares at least one tagged friend (or both are solo with matching category/title).
 */
export function findPotentialDuplicate(candidate, existingExpenses, editingId = null) {
  if (!candidate || candidate.totalPaise <= 0) return null;
  const candidateFriends = new Set(candidate.friendIds || []);

  for (const exp of existingExpenses) {
    if (editingId && exp.id === editingId) continue;
    if (exp.type === 'settlement') continue;
    if (exp.date !== candidate.date) continue;
    if (exp.totalPaise !== candidate.totalPaise) continue;

    const expFriends = new Set(
      (exp.splits || [])
        .map((s) => s.memberId)
        .filter((id) => id !== 'you')
    );

    if (candidateFriends.size === 0 && expFriends.size === 0) {
      if (exp.category === candidate.category) return exp;
      continue;
    }

    for (const fid of candidateFriends) {
      if (expFriends.has(fid)) {
        return exp;
      }
    }
  }
  return null;
}

/**
 * Format YYYY-MM-DD into clean date header matching screenshot ("29 Nov 2026")
 */
export function formatDateShort(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
}

/**
 * True when YYYY-MM-DD `dateStr` is strictly older than `days` calendar days before `todayStr`.
 */
export function isDateOlderThanDays(dateStr, todayStr, days = 7) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') || !/^\d{4}-\d{2}-\d{2}$/.test(todayStr || '')) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const diffDays = (Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86400000;
  return diffDays > days;
}

/**
 * Format YYYY-MM-DD into sticky header label like "TODAY • 28 NOV 2026"
 */
export function formatDateHeader(dateStr, todayStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const months = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
  ];
  const dayPadded = String(d).padStart(2, '0');
  const shortLabel = `${dayPadded} ${months[m - 1]} ${y}`;

  if (todayStr) {
    if (dateStr === todayStr) return `TODAY • ${shortLabel}`;
    const [ty, tm, td] = todayStr.split('-').map(Number);
    const yesterdayObj = new Date(ty, tm - 1, td - 1);
    const yStr = `${yesterdayObj.getFullYear()}-${String(yesterdayObj.getMonth() + 1).padStart(2, '0')}-${String(yesterdayObj.getDate()).padStart(2, '0')}`;
    if (dateStr === yStr) return `YESTERDAY • ${shortLabel}`;
  }

  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  return `${weekdays[dateObj.getDay()]} • ${shortLabel}`;
}
