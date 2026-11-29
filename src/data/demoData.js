/**
 * Rich realistic Indian Rupee (₹) demo data for SplitFeed Phase 1.
 * Includes characters inspired by the reference design + full multi-day ledger.
 */

export const CATEGORIES = [
  { id: 'FOOD', label: 'FOOD', emoji: '🍕', color: '#FF9F1C' },
  { id: 'CHAI', label: 'CHAI', emoji: '☕', color: '#FACC15' },
  { id: 'CAB', label: 'CAB', emoji: '🚕', color: '#00F0FF' },
  { id: 'GROCERY', label: 'GROCERY', emoji: '🛒', color: '#CCFF00' },
  { id: 'TECH', label: 'TECH', emoji: '⚡', color: '#8B5CF6' },
  { id: 'RENT', label: 'RENT', emoji: '🏠', color: '#FF3366' },
  { id: 'SETTLED', label: 'SETTLED', emoji: '🤝', color: '#64748B' },
];

export const FUNKY_AVATARS = [
  { id: 'orb', label: 'Cyber Orb' },
  { id: 'bolt', label: 'Volt Bolt' },
  { id: 'prism', label: 'Acid Prism' },
  { id: 'cat', label: 'Pixel Cat' },
  { id: 'ghost', label: 'Neon Ghost' },
  { id: 'bot', label: 'Dot Bot' },
  { id: 'alien', label: 'Space UFO' },
  { id: 'vinyl', label: 'Funk Vinyl' },
];

export const ACCENT_COLORS = [
  '#CCFF00', // Acid Lime
  '#00F0FF', // Electric Cyan
  '#FF3366', // Hot Coral
  '#8B5CF6', // Hyper Violet
  '#FACC15', // Solar Yellow
  '#FF6B35', // Tangerine
];

export function getLocalTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOffsetDateISO(daysAgo) {
  const now = new Date();
  now.setDate(now.getDate() - daysAgo);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const INITIAL_USER = {
  id: 'you',
  name: 'Kartavya',
  handle: '@kartavya',
  avatarId: 'prism',
  accentColor: '#CCFF00',
};

export function createDemoFriends() {
  return [
    {
      id: 'ashwani',
      name: 'Ashwani',
      handle: '+91 98110 42108',
      avatarId: 'bot',
      accentColor: '#CCFF00',
    },
    {
      id: 'amit',
      name: 'Amit',
      handle: '+91 98731 19044',
      avatarId: 'vinyl',
      accentColor: '#FF3366',
    },
    {
      id: 'siddh',
      name: 'Siddh S.',
      handle: '+91 99104 88321',
      avatarId: 'cat',
      accentColor: '#00F0FF',
    },
    {
      id: 'vikash',
      name: 'Vikash',
      handle: '+91 97178 55210',
      avatarId: 'bolt',
      accentColor: '#8B5CF6',
    },
    {
      id: 'mahi',
      name: 'Mahi',
      handle: '+91 98201 77412',
      avatarId: 'ghost',
      accentColor: '#FACC15',
    },
  ];
}

export function createDemoExpenses() {
  const today = getLocalTodayISO();
  const yesterday = getOffsetDateISO(1);
  const twoDaysAgo = getOffsetDateISO(2);
  const fourDaysAgo = getOffsetDateISO(4);

  return [
    {
      id: 'exp-1',
      title: 'Waffles',
      category: 'FOOD',
      type: 'split',
      date: today,
      time: '08:42 PM',
      createdAt: Date.now() - 1000 * 60 * 30,
      paidBy: 'you',
      totalPaise: 24000, // ₹240
      splitMode: 'equal',
      splits: [
        { memberId: 'you', amountPaise: 8000 },
        { memberId: 'ashwani', amountPaise: 8000 },
        { memberId: 'siddh', amountPaise: 8000 },
      ],
      auditLogs: [
        {
          id: 'aud-1',
          action: 'created',
          actorName: 'Kartavya',
          summaryText: 'Created by Kartavya (₹240) • 08:42 PM',
          createdAt: Date.now() - 1000 * 60 * 30,
        },
      ],
    },
    {
      id: 'exp-2',
      title: 'Chai',
      category: 'CHAI',
      type: 'split',
      date: today,
      time: '05:15 PM',
      createdAt: Date.now() - 1000 * 60 * 180,
      paidBy: 'amit',
      totalPaise: 6000, // ₹60
      splitMode: 'equal',
      splits: [
        { memberId: 'you', amountPaise: 3000 },
        { memberId: 'amit', amountPaise: 3000 },
      ],
      auditLogs: [
        {
          id: 'aud-2',
          action: 'created',
          actorName: 'Amit',
          summaryText: 'Created by Amit (₹60) • 05:15 PM',
          createdAt: Date.now() - 1000 * 60 * 180,
        },
      ],
    },
    {
      id: 'exp-3',
      title: 'Blinkit',
      category: 'GROCERY',
      type: 'split',
      date: today,
      time: '11:20 AM',
      createdAt: Date.now() - 1000 * 60 * 420,
      paidBy: 'you',
      totalPaise: 10000, // ₹100 -> 33.34, 33.33, 33.33
      splitMode: 'equal',
      splits: [
        { memberId: 'you', amountPaise: 3334 },
        { memberId: 'ashwani', amountPaise: 3333 },
        { memberId: 'vikash', amountPaise: 3333 },
      ],
      auditLogs: [
        {
          id: 'aud-3',
          action: 'created',
          actorName: 'Kartavya',
          summaryText: 'Created by Kartavya (₹100) • 11:20 AM',
          createdAt: Date.now() - 1000 * 60 * 420,
        },
      ],
    },
    {
      id: 'exp-4',
      title: 'Ear Case',
      category: 'TECH',
      type: 'solo',
      date: yesterday,
      time: '09:10 PM',
      createdAt: Date.now() - 1000 * 60 * 60 * 24,
      paidBy: 'you',
      totalPaise: 49900, // ₹499 solo
      splitMode: 'equal',
      splits: [{ memberId: 'you', amountPaise: 49900 }],
    },
    {
      id: 'exp-5',
      title: 'Uber Auto',
      category: 'CAB',
      type: 'split',
      date: yesterday,
      time: '07:05 PM',
      createdAt: Date.now() - 1000 * 60 * 60 * 27,
      paidBy: 'you',
      totalPaise: 42000, // ₹420
      splitMode: 'exact',
      splits: [
        { memberId: 'you', amountPaise: 12000 },
        { memberId: 'ashwani', amountPaise: 18000 },
        { memberId: 'vikash', amountPaise: 12000 },
      ],
      auditLogs: [
        {
          id: 'aud-5a',
          action: 'created',
          actorName: 'Kartavya',
          summaryText: 'Created by Kartavya (₹400)',
          createdAt: Date.now() - 1000 * 60 * 60 * 27,
        },
        {
          id: 'aud-5b',
          action: 'edited',
          actorName: 'Ashwani',
          summaryText: 'Edited by Ashwani ₹400 → ₹420',
          oldTotalPaise: 40000,
          newTotalPaise: 42000,
          createdAt: Date.now() - 1000 * 60 * 60 * 26,
        },
      ],
    },
    {
      id: 'exp-6',
      title: 'Siddh Settled',
      category: 'SETTLED',
      type: 'settlement',
      date: yesterday,
      time: '09:45 PM',
      createdAt: Date.now() - 1000 * 60 * 60 * 23,
      paidBy: 'siddh',
      recipientId: 'you',
      totalPaise: 8000, // ₹80 settled -> Siddh becomes ₹0!
      splitMode: 'exact',
      splits: [],
      auditLogs: [
        {
          id: 'aud-6',
          action: 'settled',
          actorName: 'Siddh S.',
          summaryText: 'Settled by Siddh S. (₹80)',
          createdAt: Date.now() - 1000 * 60 * 60 * 23,
        },
      ],
    },
    {
      id: 'exp-7',
      title: 'Wi-Fi',
      category: 'RENT',
      type: 'split',
      date: twoDaysAgo,
      time: '02:30 PM',
      createdAt: Date.now() - 1000 * 60 * 60 * 52,
      paidBy: 'amit',
      totalPaise: 99800, // ₹998
      splitMode: 'percent',
      splits: [
        { memberId: 'you', amountPaise: 39920 }, // 40%
        { memberId: 'amit', amountPaise: 59880 }, // 60%
      ],
      auditLogs: [
        {
          id: 'aud-7',
          action: 'created',
          actorName: 'Amit',
          summaryText: 'Created by Amit (₹998)',
          createdAt: Date.now() - 1000 * 60 * 60 * 52,
        },
      ],
    },
    {
      id: 'exp-8',
      title: 'Dosa',
      category: 'FOOD',
      type: 'split',
      date: fourDaysAgo,
      time: '09:15 AM',
      createdAt: Date.now() - 1000 * 60 * 60 * 98,
      paidBy: 'you',
      totalPaise: 54000, // ₹540
      splitMode: 'equal',
      splits: [
        { memberId: 'you', amountPaise: 18000 },
        { memberId: 'ashwani', amountPaise: 18000 },
        { memberId: 'vikash', amountPaise: 18000 },
      ],
      auditLogs: [
        {
          id: 'aud-8',
          action: 'created',
          actorName: 'Kartavya',
          summaryText: 'Created by Kartavya (₹540)',
          createdAt: Date.now() - 1000 * 60 * 60 * 98,
        },
      ],
    },
  ];
}

export function createDemoNotifications() {
  return [
    {
      id: 'notif-demo-1',
      actorName: 'Ashwani',
      expenseId: 'exp-5',
      action: 'edited',
      title: '✏️ Split Edited',
      message: 'Ashwani edited "Uber Auto to CyberHub" from ₹400 to ₹420 at 07:08 PM.',
      amountPaise: 42000,
      isRead: false,
      createdAt: Date.now() - 1000 * 60 * 45,
    },
    {
      id: 'notif-demo-2',
      actorName: 'Amit',
      expenseId: 'exp-2',
      action: 'created',
      title: '⚡ New Split Added',
      message: 'Amit added "Cutting Chai & Bun Maska" for ₹60 (Your share ₹30).',
      amountPaise: 6000,
      isRead: false,
      createdAt: Date.now() - 1000 * 60 * 180,
    },
    {
      id: 'notif-demo-3',
      actorName: 'Siddh S.',
      expenseId: 'exp-6',
      action: 'settled',
      title: '🤝 Settlement Recorded',
      message: 'Siddh S. settled ₹80 for Belgian Waffles.',
      amountPaise: 8000,
      isRead: true,
      createdAt: Date.now() - 1000 * 60 * 60 * 23,
    },
  ];
}
