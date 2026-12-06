import { describe, it, expect } from 'vitest';
import { resolveBackNavigationStep, getActiveNavDepth } from './navigationHistory.js';

describe('Outlays Android Back Navigation Stack', () => {
  it('steps back one layer at a time before reaching root feed', () => {
    // Deepest: Expense modal step 3 on top of Friends tab
    const s1 = resolveBackNavigationStep({
      activeTab: 'friends',
      expenseModalOpen: true,
      expenseModalStep: 3,
    });
    expect(s1).toEqual({ action: 'prevExpenseStep', nextStep: 2 });

    const s2 = resolveBackNavigationStep({
      activeTab: 'friends',
      expenseModalOpen: true,
      expenseModalStep: 1,
    });
    expect(s2).toEqual({ action: 'closeExpenseModal' });

    const s3 = resolveBackNavigationStep({
      activeTab: 'friends',
      drawerFriendId: 'f1',
    });
    expect(s3).toEqual({ action: 'closeFriendDrawer' });

    const s4 = resolveBackNavigationStep({
      activeTab: 'friends',
      drawerFriendId: null,
    });
    expect(s4).toEqual({ action: 'switchTabFeed' });

    const s5 = resolveBackNavigationStep({
      activeTab: 'feed',
    });
    expect(s5).toEqual({ action: 'stayAtRoot' });
  });

  it('tracks navigation depth accurately across overlays and wizard steps', () => {
    expect(getActiveNavDepth({ activeTab: 'feed' })).toBe(0);
    expect(getActiveNavDepth({ activeTab: 'insights' })).toBe(1);
    expect(
      getActiveNavDepth({ activeTab: 'feed', expenseModalOpen: true, expenseModalStep: 2 })
    ).toBe(2);
    expect(
      getActiveNavDepth({ activeTab: 'friends', drawerFriendId: 'f1', settleTarget: { friend: {} } })
    ).toBe(3);
  });
});
