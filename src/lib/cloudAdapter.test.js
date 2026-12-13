import { describe, it, expect } from 'vitest';
import {
  mapCloudDataToLedger,
  addCloudFriend,
  buildSaveExpenseRpcPayload,
  mapCloudSettlementRequests,
} from './cloudAdapter.js';
import { computeLedgerSummary } from '../engine/ledger.js';

describe('Cloud Adapter Bidirectional Shadow-to-User Mapping', () => {
  it('computes exact opposite net balances for payer and linked shadow friend', () => {
    const userKartavya = '11111111-1111-1111-1111-111111111111';
    const userAshwani = '22222222-2222-2222-2222-222222222222';
    const friendRowKartavyaToAshwani = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const friendRowAshwaniToKartavya = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    const dbExpenses = [
      {
        id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
        created_by: userKartavya,
        title: 'Waffles',
        category: 'FOOD',
        expense_type: 'split',
        expense_date: '2026-11-28',
        expense_time: '08:00 PM',
        total_paise: 24000,
        split_mode: 'equal',
        paid_by_user_id: userKartavya,
        paid_by_friend_id: null,
        expense_splits: [
          { user_id: userKartavya, friend_id: null, amount_paise: 12000 },
          {
            user_id: userAshwani,
            friend_id: friendRowKartavyaToAshwani,
            amount_paise: 12000,
          },
        ],
        expense_audit_logs: [
          {
            id: 'audit-1',
            action: 'created',
            actor_name: 'Kartavya',
            summary_text: 'Created by Kartavya (₹240) at 08:00 PM',
            old_total_paise: null,
            new_total_paise: 24000,
            created_at: '2026-11-28T14:30:00Z',
          },
        ],
      },
    ];

    // Kartavya's perspective (+₹120 receivable from Ashwani)
    const kartavyaFriendsDb = [
      {
        id: friendRowKartavyaToAshwani,
        name: 'Ashwani',
        contact_value: '+91 98110 42108',
        avatar_id: 'bot',
        accent_color: '#CCFF00',
        linked_user_id: userAshwani,
        linked_profile: {
          avatar_url: 'https://lh3.googleusercontent.com/a/example-ashwani',
          avatar_id: 'bot',
          accent_color: '#CCFF00',
        },
      },
    ];
    const kartavyaMapped = mapCloudDataToLedger(
      userKartavya,
      kartavyaFriendsDb,
      dbExpenses
    );
    expect(kartavyaMapped.friends[0].avatarUrl).toBe(
      'https://lh3.googleusercontent.com/a/example-ashwani'
    );
    const kartavyaLedger = computeLedgerSummary(
      kartavyaMapped.friends,
      kartavyaMapped.expenses
    );
    expect(kartavyaLedger.myTrueSpendPaise).toBe(12000);
    expect(kartavyaLedger.byFriend[friendRowKartavyaToAshwani].netPaise).toBe(12000);
    expect(kartavyaMapped.expenses[0].auditLogs).toHaveLength(1);
    expect(kartavyaMapped.expenses[0].auditLogs[0].summaryText).toContain('Created by Kartavya');

    // Ashwani's perspective (-₹120 payable to Kartavya)
    const ashwaniFriendsDb = [
      {
        id: friendRowAshwaniToKartavya,
        name: 'Kartavya',
        contact_value: '@kartavya',
        avatar_id: 'prism',
        accent_color: '#CCFF00',
        linked_user_id: userKartavya,
      },
    ];
    const ashwaniMapped = mapCloudDataToLedger(
      userAshwani,
      ashwaniFriendsDb,
      dbExpenses
    );
    const ashwaniLedger = computeLedgerSummary(
      ashwaniMapped.friends,
      ashwaniMapped.expenses
    );
    expect(ashwaniLedger.myTrueSpendPaise).toBe(12000);
    expect(ashwaniLedger.byFriend[friendRowAshwaniToKartavya].netPaise).toBe(-12000);
  });

  it('keeps shadow friends functional before they ever sign up', () => {
    const userKartavya = '11111111-1111-1111-1111-111111111111';
    const shadowFriendId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

    const mapped = mapCloudDataToLedger(
      userKartavya,
      [
        {
          id: shadowFriendId,
          name: 'Vikash (Shadow)',
          contact_value: '+91 97178 55210',
          avatar_id: 'bolt',
          accent_color: '#8B5CF6',
          linked_user_id: null,
        },
      ],
      [
        {
          id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
          created_by: userKartavya,
          title: 'Cab',
          category: 'CAB',
          expense_type: 'split',
          expense_date: '2026-11-28',
          expense_time: '09:00 PM',
          total_paise: 10000,
          split_mode: 'equal',
          paid_by_user_id: userKartavya,
          paid_by_friend_id: null,
          expense_splits: [
            { user_id: userKartavya, friend_id: null, amount_paise: 5000 },
            { user_id: null, friend_id: shadowFriendId, amount_paise: 5000 },
          ],
        },
      ]
    );

    expect(mapped.friends[0].isShadow).toBe(true);
    const ledger = computeLedgerSummary(mapped.friends, mapped.expenses);
    expect(ledger.byFriend[shadowFriendId].netPaise).toBe(5000);
  });

  it('rejects adding a shadow friend without a verified registered linkedUserId', async () => {
    await expect(
      addCloudFriend('11111111-1111-1111-1111-111111111111', {
        name: 'Shadow User',
        handle: '@shadow',
        avatarId: 'alien',
        accentColor: '#E4E4E7',
      })
    ).rejects.toThrow();
  });

  it('always includes p_note (null when blank) in RPC payload to prevent PGRST203 overload ambiguity', () => {
    const baseSplit = {
      id: 'exp-123',
      title: 'Dinner',
      note: '   ',
      category: 'FOOD',
      type: 'split',
      date: '2026-12-06',
      time: '09:00 PM',
      totalPaise: 50000,
      splitMode: 'equal',
      paidBy: 'you',
      splits: [
        { memberId: 'you', amountPaise: 25000 },
        { memberId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', amountPaise: 25000 },
      ],
    };

    const blankNotePayload = buildSaveExpenseRpcPayload(baseSplit);
    expect('p_note' in blankNotePayload).toBe(true);
    expect(blankNotePayload.p_note).toBeNull();
    expect(blankNotePayload.p_expense_id).toBeNull();

    const withNotePayload = buildSaveExpenseRpcPayload({
      ...baseSplit,
      note: '  Birthday treat  ',
    });
    expect(withNotePayload.p_note).toBe('Birthday treat');
  });

  it('prefers live linked_profile.display_name over stale friends.name and maps per-split settlement requests', () => {
    const me = '11111111-1111-1111-1111-111111111111';
    const friendUid = '22222222-2222-2222-2222-222222222222';
    const friendRowId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

    const mapped = mapCloudDataToLedger(
      me,
      [
        {
          id: friendRowId,
          name: 'Old Name',
          contact_value: '@old',
          linked_user_id: friendUid,
          linked_profile: {
            display_name: 'Updated Name',
            avatar_url: null,
            avatar_id: 'orb',
            accent_color: '#FFFFFF',
            upi_id: 'updated@upi',
          },
        },
      ],
      []
    );
    expect(mapped.friends[0].name).toBe('Updated Name');

    const mappedReqs = mapCloudSettlementRequests(me, mapped.friends, [
      {
        id: 'req-1',
        initiator_user_id: me,
        counterparty_user_id: friendUid,
        payer_user_id: friendUid,
        recipient_user_id: me,
        amount_paise: 5000,
        method: 'upi',
        status: 'PENDING_COUNTERPARTY',
        source_expense_id: 'exp-99',
        split_member_user_id: friendUid,
      },
    ]);
    expect(mappedReqs[0]).toMatchObject({
      sourceExpenseId: 'exp-99',
      splitMemberId: friendRowId,
    });
  });
});
