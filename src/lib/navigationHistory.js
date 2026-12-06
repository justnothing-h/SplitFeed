/**
 * Android / Browser History Stack Controller for Outlays.
 * Prevents a single hardware Back button press from exiting the PWA/tab when
 * navigating across tabs, drawers, modals, or wizard steps.
 */

export const BASE_NAV_STATE = Object.freeze({ outlaysLayer: 'root' });

/**
 * Pure resolver returning the next UI transition when the user presses Back (`popstate`).
 */
export function resolveBackNavigationStep({
  settleTarget,
  addFriendOpen,
  notifModalOpen,
  editProfileOpen,
  sqlSetupOpen,
  expenseModalOpen,
  expenseModalStep = 1,
  drawerFriendId,
  activeTab,
}) {
  if (sqlSetupOpen) return { action: 'closeSqlSetup' };
  if (settleTarget) return { action: 'closeSettleModal' };
  if (addFriendOpen) return { action: 'closeAddFriendModal' };
  if (notifModalOpen) return { action: 'closeNotifications' };
  if (editProfileOpen) return { action: 'closeEditProfile' };
  if (expenseModalOpen) {
    if (expenseModalStep > 1) {
      return { action: 'prevExpenseStep', nextStep: expenseModalStep - 1 };
    }
    return { action: 'closeExpenseModal' };
  }
  if (drawerFriendId) return { action: 'closeFriendDrawer' };
  if (activeTab && activeTab !== 'feed') {
    return { action: 'switchTabFeed' };
  }
  return { action: 'stayAtRoot' };
}

export function getActiveNavDepth({
  settleTarget,
  addFriendOpen,
  notifModalOpen,
  editProfileOpen,
  sqlSetupOpen,
  expenseModalOpen,
  expenseModalStep = 1,
  drawerFriendId,
  activeTab,
}) {
  let depth = 0;
  if (activeTab && activeTab !== 'feed') depth += 1;
  if (drawerFriendId) depth += 1;
  if (expenseModalOpen) depth += Math.max(1, expenseModalStep);
  if (settleTarget || addFriendOpen || notifModalOpen || editProfileOpen || sqlSetupOpen) {
    depth += 1;
  }
  return depth;
}
