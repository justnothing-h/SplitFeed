import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  Plus,
  Home,
  Users,
  X,
  ArrowRight,
  Bell,
  BarChart3,
  Clock,
  CheckCircle2,
  XCircle,
  Download,
  Check,
} from 'lucide-react';
import { getLocalTodayISO } from './data/constants.js';
import {
  computeLedgerSummary,
  groupExpensesByDate,
  formatDateShort,
  formatRupees,
  analyzeExpenseForYou,
} from './engine/ledger.js';
import {
  ENTRY_VERIFICATION,
  isExpenseFullySettled,
  validateNotFutureDateISO,
  computeEntryIntegrityHash,
  canVerifyEntry,
  canCancelPendingEntry,
  getEntryMutationPermissions,
  reconcileSettledSplitsForFriend,
  sortFriendsByBalanceAmount,
  getFirstName,
  filterStoryEntriesForFriend,
  MONTHLY_REMINDER_LIMIT,
} from './engine/immutableLedger.js';
import {
  SETTLEMENT_REQ_STATUS,
  canInitiateTwoStepSettlement,
  canApproveSettlementRequest,
  canCancelSettlementRequest,
  buildTwoStepApprovalSummary,
} from './engine/twoStepSettlement.js';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient.js';
import {
  fetchMyProfile,
  completeOnboardingProfile,
  claimShadowProfiles,
  fetchCloudLedger,
  fetchCloudNotifications,
  markCloudNotificationRead,
  markAllCloudNotificationsRead,
  mapCloudNotification,
  addCloudFriend,
  removeCloudFriend,
  saveCloudExpense,
  deleteCloudExpense,
  verifyCloudSharedEntry,
  saveCloudMyUpiId,
  saveCloudFriendUpiId,
  fetchCloudSettlementRequests,
  createCloudSettlementRequest,
  respondCloudSettlementRequest,
  fetchMonthlyReminderQuota,
  sendCloudSettlementReminder,
  isSchemaMissingError,
} from './lib/cloudAdapter.js';
import {
  resolveBackNavigationStep,
  getActiveNavDepth,
} from './lib/navigationHistory.js';
import {
  resolveCloudViewGate,
  hasAuthCallbackParams,
} from './lib/authHelpers.js';
import {
  subscribeToOutlaysRealtime,
  getBrowserNotificationPermission,
  dispatchBrowserNotification,
} from './lib/realtimeSync.js';
import {
  getPushSupportState,
  enableDevicePushNotifications,
  syncExistingPushSubscription,
  unsubscribePushOnDevice,
  triggerPushDispatch,
} from './lib/pushNotifications.js';
import { StoriesBar } from './components/StoriesBar.jsx';
import { FeedCard } from './components/FeedCard.jsx';
import { ExpenseModal } from './components/ExpenseModal.jsx';
import { FriendDrawer } from './components/FriendDrawer.jsx';
import { AddFriendModal } from './components/AddFriendModal.jsx';
import { NotificationToast } from './components/NotificationToast.jsx';
import { NotificationCenterModal } from './components/NotificationCenterModal.jsx';
import { DiagnosticsPanel } from './components/DiagnosticsPanel.jsx';
import { FunkyLogo } from './components/FunkyLogo.jsx';
import { AuthScreen } from './components/AuthScreen.jsx';
import { OnboardingModal } from './components/OnboardingModal.jsx';
import { SqlSetupModal } from './components/SqlSetupModal.jsx';
import { InsightsView } from './components/InsightsView.jsx';
import { SettleUpModal } from './components/SettleUpModal.jsx';

const STORAGE_KEYS = {
  USER: 'outlays_user_v2',
  FRIENDS: 'outlays_friends_v2',
  EXPENSES: 'outlays_expenses_v2',
  NOTIFICATIONS: 'outlays_notifications_v2',
  SETTLEMENT_REQUESTS: 'outlays_settlement_requests_v2',
  REMINDERS: 'outlays_reminder_log_v1',
};

const EMPTY_USER = {
  id: 'you',
  name: 'You',
  handle: '@you',
  avatarId: 'orb',
  accentColor: '#FFFFFF',
};

function loadObjectFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function loadFromStorage(key, fallbackFactory) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallbackFactory();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return fallbackFactory();
  } catch {
    return fallbackFactory();
  }
}

export default function App() {
  const dataMode = isSupabaseConfigured ? 'cloud' : 'local';

  // Supabase Auth & Profile State
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [session, setSession] = useState(null);
  const [cloudProfile, setCloudProfile] = useState(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [profileSyncedUserId, setProfileSyncedUserId] = useState(null);
  const [profileLoadError, setProfileLoadError] = useState('');
  const [sqlSetupOpen, setSqlSetupOpen] = useState(false);
  const [sqlInitialTab, setSqlInitialTab] = useState('phase6');
  const [needsPhase3Migration, setNeedsPhase3Migration] = useState(false);
  const [needsPhase5Migration, setNeedsPhase5Migration] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Fallback Local Storage State (strictly empty when unseeded; zero demo seed data)
  const [localUser, setLocalUser] = useState(() =>
    loadObjectFromStorage(STORAGE_KEYS.USER, EMPTY_USER)
  );
  const [localFriends, setLocalFriends] = useState(() =>
    loadFromStorage(STORAGE_KEYS.FRIENDS, () => [])
  );
  const [localExpenses, setLocalExpenses] = useState(() =>
    loadFromStorage(STORAGE_KEYS.EXPENSES, () => [])
  );
  const [localNotifications, setLocalNotifications] = useState(() =>
    loadFromStorage(STORAGE_KEYS.NOTIFICATIONS, () => [])
  );
  const [localSettlementRequests, setLocalSettlementRequests] = useState(() =>
    loadFromStorage(STORAGE_KEYS.SETTLEMENT_REQUESTS, () => [])
  );

  // Cloud Mode State
  const [cloudFriends, setCloudFriends] = useState([]);
  const [cloudExpenses, setCloudExpenses] = useState([]);
  const [cloudNotifications, setCloudNotifications] = useState([]);
  const [cloudSettlementRequests, setCloudSettlementRequests] = useState([]);

  // Phase 3 Pulse & Notification Center State
  const [pulsingExpenseIds, setPulsingExpenseIds] = useState([]);
  const [pulsingFriendIds, setPulsingFriendIds] = useState([]);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [browserPermission, setBrowserPermission] = useState(() =>
    getBrowserNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const pushSupportState = getPushSupportState();

  // Navigation & filter state
  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'friends'
  const [filterType, setFilterType] = useState('ALL'); // 'ALL' | 'PENDING' | 'SPLIT' | 'SOLO'
  const [showSettledExpenses, setShowSettledExpenses] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerFriendId, setDrawerFriendId] = useState(null);
  const [cloudReminderQuota, setCloudReminderQuota] = useState({
    used: 0,
    remaining: MONTHLY_REMINDER_LIMIT,
    limit: MONTHLY_REMINDER_LIMIT,
  });
  const [localReminderTimestamps, setLocalReminderTimestamps] = useState(() =>
    loadFromStorage(STORAGE_KEYS.REMINDERS, () => [])
  );

  // Modals & notifications
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseModalStep, setExpenseModalStep] = useState(1);
  const [editingExpense, setEditingExpense] = useState(null);
  const [defaultModalFriendId, setDefaultModalFriendId] = useState(null);
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [settleTarget, setSettleTarget] = useState(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
  const [pendingQuickAdd, setPendingQuickAdd] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('action') === 'add';
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState(null);

  const pulseTimersRef = useRef([]);
  const navDepthRef = useRef(0);
  const navStateRef = useRef({});
  navStateRef.current = {
    settleTarget,
    addFriendOpen,
    notifModalOpen,
    editProfileOpen,
    sqlSetupOpen,
    expenseModalOpen,
    expenseModalStep,
    drawerFriendId,
    activeTab,
  };

  // Android Back Button & Browser History Stack Support
  useEffect(() => {
    const nextDepth = getActiveNavDepth({
      settleTarget,
      addFriendOpen,
      notifModalOpen,
      editProfileOpen,
      sqlSetupOpen,
      expenseModalOpen,
      expenseModalStep,
      drawerFriendId,
      activeTab,
    });

    if (nextDepth > navDepthRef.current) {
      for (let d = navDepthRef.current + 1; d <= nextDepth; d++) {
        window.history.pushState({ outlaysDepth: d }, '');
      }
    }
    navDepthRef.current = nextDepth;
  }, [
    settleTarget,
    addFriendOpen,
    notifModalOpen,
    editProfileOpen,
    sqlSetupOpen,
    expenseModalOpen,
    expenseModalStep,
    drawerFriendId,
    activeTab,
  ]);

  useEffect(() => {
    const onPopState = () => {
      const transition = resolveBackNavigationStep(navStateRef.current);
      if (transition.action === 'stayAtRoot') return;

      navDepthRef.current = Math.max(0, navDepthRef.current - 1);
      switch (transition.action) {
        case 'closeSqlSetup':
          setSqlSetupOpen(false);
          break;
        case 'closeSettleModal':
          setSettleTarget(null);
          break;
        case 'closeAddFriendModal':
          setAddFriendOpen(false);
          break;
        case 'closeNotifications':
          setNotifModalOpen(false);
          break;
        case 'closeEditProfile':
          setEditProfileOpen(false);
          break;
        case 'prevExpenseStep':
          setExpenseModalStep(transition.nextStep);
          break;
        case 'closeExpenseModal':
          setExpenseModalOpen(false);
          setEditingExpense(null);
          setExpenseModalStep(1);
          break;
        case 'closeFriendDrawer':
          setDrawerFriendId(null);
          break;
        case 'switchTabFeed':
          setActiveTab('feed');
          break;
        default:
          break;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const triggerPulse = useCallback((expenseId, friendIds = []) => {
    if (expenseId) {
      setPulsingExpenseIds((prev) =>
        prev.includes(expenseId) ? prev : [...prev, expenseId]
      );
    }
    if (friendIds.length > 0) {
      setPulsingFriendIds((prev) => [...new Set([...prev, ...friendIds])]);
    }
    const timer = setTimeout(() => {
      if (expenseId) {
        setPulsingExpenseIds((prev) => prev.filter((id) => id !== expenseId));
      }
      if (friendIds.length > 0) {
        setPulsingFriendIds((prev) => prev.filter((id) => !friendIds.includes(id)));
      }
    }, 3600);
    pulseTimersRef.current.push(timer);
  }, []);

  useEffect(() => {
    return () => {
      pulseTimersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  // Phase 4: PWA Install Prompt & Home Screen ?action=add Quick-Add Shortcut
  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const cloudGate = resolveCloudViewGate({
    dataMode,
    isSupabaseConfigured,
    authLoading,
    session,
    sqlSetupOpen,
    profileSyncedUserId,
    profileLoadError,
    cloudProfile,
  });

  const isMainShellReady = cloudGate === 'main';

  useEffect(() => {
    if (!pendingQuickAdd || !isMainShellReady) return;
    setPendingQuickAdd(false);
    setEditingExpense(null);
    setDefaultModalFriendId(null);
    setExpenseModalOpen(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('action');
      window.history.replaceState({}, document.title, url.pathname + url.search);
    } catch {
      // Ignore
    }
  }, [pendingQuickAdd, isMainShellReady]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(localUser));
    } catch {
      // Ignore
    }
  }, [localUser]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.FRIENDS, JSON.stringify(localFriends));
    } catch {
      // Ignore
    }
  }, [localFriends]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(localExpenses));
    } catch {
      // Ignore
    }
  }, [localExpenses]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.NOTIFICATIONS,
        JSON.stringify(localNotifications)
      );
    } catch {
      // Ignore
    }
  }, [localNotifications]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.SETTLEMENT_REQUESTS,
        JSON.stringify(localSettlementRequests)
      );
    } catch {
      // Ignore
    }
  }, [localSettlementRequests]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.REMINDERS,
        JSON.stringify(localReminderTimestamps)
      );
    } catch {
      // Ignore
    }
  }, [localReminderTimestamps]);

  const showToast = useCallback((header, message) => {
    setToast({ id: Date.now(), header, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Listen to Supabase Auth session changes
  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    const clearCallbackNoise = () => {
      try {
        if (!hasAuthCallbackParams(window.location.search, window.location.hash)) return;
        const url = new URL(window.location.href);
        const keptParams = new URLSearchParams();
        if (url.searchParams.has('action')) {
          keptParams.set('action', url.searchParams.get('action'));
        }
        const qs = keptParams.toString();
        window.history.replaceState({}, document.title, url.pathname + (qs ? `?${qs}` : ''));
      } catch {
        // Ignore history API restrictions
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const active = data.session || null;
      setSession(active);
      setAuthLoading(false);
      if (active) {
        clearCallbackNoise();
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession || null);
      if (!nextSession) {
        setCloudProfile(null);
        setProfileSyncedUserId(null);
        setProfileLoadError('');
        setCloudFriends([]);
        setCloudExpenses([]);
        setCloudNotifications([]);
        setCloudSettlementRequests([]);
        setRealtimeConnected(false);
      } else {
        clearCallbackNoise();
      }
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  // Load profile + claim shadow profiles + fetch cloud ledger & notifications
  const syncCloudState = useCallback(
    async (activeSession) => {
      if (!activeSession?.user?.id || !supabase) return;
      setCloudSyncing(true);
      setProfileLoadError('');
      try {
        const profile = await fetchMyProfile(activeSession.user.id);
        const oauthAvatar =
          activeSession.user.user_metadata?.avatar_url ||
          activeSession.user.user_metadata?.picture ||
          null;
        if (profile && !profile.avatar_url && oauthAvatar) {
          supabase
            .from('profiles')
            .update({ avatar_url: oauthAvatar })
            .eq('id', activeSession.user.id)
            .then(() => {});
          setCloudProfile({ ...profile, avatar_url: oauthAvatar });
        } else {
          setCloudProfile(profile);
        }
        setProfileSyncedUserId(activeSession.user.id);

        if (profile?.onboarded) {
          const claimed = await claimShadowProfiles();
          if (claimed > 0) {
            showToast(
              'Friends Linked',
              `Linked ${claimed} shared friend record${claimed > 1 ? 's' : ''} to your account.`
            );
          }
          const [ledger, notifs, quota] = await Promise.all([
            fetchCloudLedger(activeSession.user.id),
            fetchCloudNotifications(activeSession.user.id),
            fetchMonthlyReminderQuota(),
          ]);
          const reqResult = await fetchCloudSettlementRequests(
            activeSession.user.id,
            ledger.friends
          );
          setCloudFriends(ledger.friends);
          setCloudExpenses(ledger.expenses);
          setNeedsPhase3Migration(Boolean(ledger.needsPhase3Migration));
          setCloudNotifications(notifs);
          setCloudReminderQuota(quota);
          setCloudSettlementRequests(reqResult.requests);
          setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));
          syncExistingPushSubscription(activeSession.user.id).then((synced) => {
            if (synced) setPushSubscribed(true);
          });
        }
        setSqlSetupOpen(false);
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase2');
          setSqlSetupOpen(true);
        } else {
          const msg = err?.message || 'Could not sync with server.';
          setProfileLoadError(msg);
          showToast('Sync Error', msg);
        }
      } finally {
        setCloudSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (dataMode === 'cloud' && session?.user?.id) {
      syncCloudState(session);
    }
  }, [dataMode, session, syncCloudState]);

  const isCloudActive = dataMode === 'cloud' && isSupabaseConfigured && Boolean(session);

  // Phase 3: Wire Supabase Realtime Subscriptions
  useEffect(() => {
    if (!isCloudActive || !session?.user?.id || !cloudProfile?.onboarded) {
      setRealtimeConnected(false);
      return;
    }

    setRealtimeConnected(true);
    const unsubscribe = subscribeToOutlaysRealtime(session.user.id, {
      onLedgerChange: async (evt) => {
        try {
          const ledger = await fetchCloudLedger(session.user.id);
          const reqResult = await fetchCloudSettlementRequests(
            session.user.id,
            ledger.friends
          );
          setCloudFriends(ledger.friends);
          setCloudExpenses(ledger.expenses);
          setNeedsPhase3Migration(Boolean(ledger.needsPhase3Migration));
          setCloudSettlementRequests(reqResult.requests);
          setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));

          const targetExp = ledger.expenses.find((e) => e.id === evt.expenseId);
          const affectedFriendIds = targetExp
            ? (targetExp.splits || [])
                .map((s) => s.memberId)
                .filter((id) => id !== 'you')
            : [];
          if (evt.friendId) affectedFriendIds.push(evt.friendId);

          triggerPulse(evt.expenseId, affectedFriendIds);

          if (evt.isRemote && evt.table === 'settlement_requests') {
            showToast(
              'Settlement Updated',
              'A friend updated a settlement request.'
            );
          } else if (evt.isRemote && evt.table === 'expenses') {
            showToast(
              'Ledger Updated',
              targetExp
                ? `Updated "${targetExp.title}" (${formatRupees(targetExp.totalPaise, { rounded: true })})`
                : 'Ledger synced from a friend.'
            );
          }
        } catch {
          // Ignore transient refresh issues during rapid multi-row writes
        }
      },
      onNewNotification: (rawRow) => {
        const mapped = mapCloudNotification(rawRow);
        setCloudNotifications((prev) =>
          prev.some((n) => n.id === mapped.id) ? prev : [mapped, ...prev]
        );
        showToast(mapped.title, mapped.message);
        dispatchBrowserNotification(mapped.title, mapped.message);
      },
    });

    return () => {
      unsubscribe();
      setRealtimeConnected(false);
    };
  }, [isCloudActive, session?.user?.id, cloudProfile?.onboarded, triggerPulse, showToast]);

  const googleAvatarUrl =
    session?.user?.user_metadata?.avatar_url ||
    session?.user?.user_metadata?.picture ||
    null;

  const user = useMemo(() => {
    if (isCloudActive && cloudProfile) {
      return {
        id: 'you',
        name: cloudProfile.display_name || 'You',
        handle: cloudProfile.handle || '@user',
        avatarId: cloudProfile.avatar_id || 'prism',
        avatarUrl: cloudProfile.avatar_url || googleAvatarUrl || null,
        accentColor: cloudProfile.accent_color || '#CCFF00',
        upiId: cloudProfile.upi_id || '',
      };
    }
    return {
      id: 'you',
      name: cloudProfile?.display_name || localUser.name,
      handle: cloudProfile?.handle || localUser.handle,
      avatarId: cloudProfile?.avatar_id || localUser.avatarId,
      avatarUrl: cloudProfile?.avatar_url || localUser.avatarUrl || googleAvatarUrl || null,
      accentColor: '#FFFFFF',
      upiId: cloudProfile?.upi_id || localUser.upiId || '',
    };
  }, [isCloudActive, cloudProfile, googleAvatarUrl, localUser]);

  const friends = isCloudActive ? cloudFriends : localFriends;
  const expenses = isCloudActive ? cloudExpenses : localExpenses;
  const notifications = isCloudActive ? cloudNotifications : localNotifications;
  const settlementRequests = isCloudActive
    ? cloudSettlementRequests
    : localSettlementRequests;
  const pendingSettlementRequests = useMemo(
    () =>
      (settlementRequests || []).filter(
        (r) => r.status === SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY
      ),
    [settlementRequests]
  );
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const friendsMap = useMemo(() => {
    const map = {};
    for (const f of friends) map[f.id] = f;
    return map;
  }, [friends]);

  // Core ledger calculation (Integer Paise Engine)
  const ledgerSummary = useMemo(
    () => computeLedgerSummary(friends, expenses),
    [friends, expenses]
  );

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((exp) => {
      const analysis = analyzeExpenseForYou(exp);
      const isSettled = exp.type === 'settlement' || isExpenseFullySettled(exp);
      // Settled expenses stay tucked aside unless the nav-bar Settled toggle is turned on
      if (isSettled) return false;
      if (filterType === 'SOLO' && analysis.kind !== 'solo') return false;
      if (filterType === 'SPLIT' && analysis.kind !== 'split') return false;
      if (
        filterType === 'PENDING' &&
        exp.verificationStatus !== ENTRY_VERIFICATION.PENDING &&
        !(exp.type === 'split' && !isSettled)
      ) {
        return false;
      }

      if (!q) return true;
      const titleMatch = (exp.title || '').toLowerCase().includes(q);
      const catMatch = (exp.category || '').toLowerCase().includes(q);
      const payerName =
        exp.paidBy === 'you' ? 'you' : (friendsMap[exp.paidBy]?.name || '').toLowerCase();
      const splitFriendMatch = (exp.splits || []).some((s) =>
        (friendsMap[s.memberId]?.name || '').toLowerCase().includes(q)
      );
      return titleMatch || catMatch || payerName.includes(q) || splitFriendMatch;
    });
  }, [expenses, filterType, searchQuery, friendsMap]);

  const settledExpensesList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses
      .filter((exp) => {
        const isSettled = exp.type === 'settlement' || isExpenseFullySettled(exp);
        if (!isSettled) return false;
        if (!q) return true;
        const titleMatch = (exp.title || '').toLowerCase().includes(q);
        const catMatch = (exp.category || '').toLowerCase().includes(q);
        const payerName =
          exp.paidBy === 'you' ? 'you' : (friendsMap[exp.paidBy]?.name || '').toLowerCase();
        const splitFriendMatch = (exp.splits || []).some((s) =>
          (friendsMap[s.memberId]?.name || '').toLowerCase().includes(q)
        );
        return titleMatch || catMatch || payerName.includes(q) || splitFriendMatch;
      })
      .sort((a, b) => {
        if ((b.date || '') !== (a.date || '')) return (b.date || '').localeCompare(a.date || '');
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }, [expenses, searchQuery, friendsMap]);

  const localReminderQuota = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();
    const used = (localReminderTimestamps || []).filter((ts) => {
      const d = new Date(ts);
      return d.getMonth() === curMonth && d.getFullYear() === curYear;
    }).length;
    return {
      used,
      remaining: Math.max(0, MONTHLY_REMINDER_LIMIT - used),
      limit: MONTHLY_REMINDER_LIMIT,
    };
  }, [localReminderTimestamps]);

  const activeReminderQuota = isCloudActive ? cloudReminderQuota : localReminderQuota;

  const sortedFriends = useMemo(
    () => sortFriendsByBalanceAmount(friends, ledgerSummary.byFriend),
    [friends, ledgerSummary.byFriend]
  );

  // Pending verifications initiated for this user stay pinned at the top of the expense log;
  // once verified or declined, they move into their original expense date group.
  const topVerificationExpenses = useMemo(
    () =>
      filteredExpenses
        .filter((exp) => canVerifyEntry(exp, 'you'))
        .sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          return (b.createdAt || 0) - (a.createdAt || 0);
        }),
    [filteredExpenses]
  );

  const groupedFeed = useMemo(() => {
    const pinnedIds = new Set(topVerificationExpenses.map((e) => e.id));
    const regularEntries = filteredExpenses.filter((exp) => !pinnedIds.has(exp.id));
    return groupExpensesByDate(regularEntries);
  }, [filteredExpenses, topVerificationExpenses]);

  const activeDrawerFriend = drawerFriendId ? friendsMap[drawerFriendId] : null;
  const activeDrawerExpenses = useMemo(() => {
    if (!drawerFriendId) return [];
    return filterStoryEntriesForFriend(expenses, drawerFriendId);
  }, [drawerFriendId, expenses]);

  // Handlers
  const handleSaveExpense = async (savedExpense) => {
    const dateCheck = validateNotFutureDateISO(savedExpense.date, getLocalTodayISO());
    if (!dateCheck.valid) {
      showToast('Invalid Date', dateCheck.reason);
      return;
    }

    const existing = expenses.find((e) => e.id === savedExpense.id);
    const isEdit = Boolean(existing);
    if (isEdit) {
      const perms = getEntryMutationPermissions(existing);
      if (!perms.canEdit) {
        showToast('Entry Locked', perms.reason);
        return;
      }
    }

    const taggedFriendIds = (savedExpense.splits || [])
      .map((s) => s.memberId)
      .filter((id) => id !== 'you');

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        const rpcRes = await saveCloudExpense(savedExpense);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        setNeedsPhase3Migration(Boolean(ledger.needsPhase3Migration));
        triggerPulse(rpcRes?.expense_id || savedExpense.id, taggedFriendIds);
        if (savedExpense.type === 'split' && taggedFriendIds.length > 0) {
          triggerPushDispatch({ expenseId: rpcRes?.expense_id || null });
        }
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase6');
          setSqlSetupOpen(true);
        } else {
          showToast('Save Failed', err.message || 'Could not save entry.');
        }
        setCloudSyncing(false);
        return;
      } finally {
        setCloudSyncing(false);
      }
    } else {
      const nowTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      const isSharedSplit = savedExpense.type === 'split' && taggedFriendIds.length > 0;
      const nextStatus = isSharedSplit
        ? ENTRY_VERIFICATION.PENDING
        : ENTRY_VERIFICATION.VERIFIED;

      const enrichedExpense = {
        ...savedExpense,
        createdBy: 'you',
        verificationStatus: nextStatus,
        awaitingPartyIds: isSharedSplit ? taggedFriendIds : [],
        verifiedByPartyIds: ['you'],
        isLocked: false,
        integrityHash: computeEntryIntegrityHash({
          ...savedExpense,
          verificationStatus: nextStatus,
        }),
        auditLogs: [
          ...(existing?.auditLogs || []),
          {
            id: `aud-${Date.now()}`,
            action: isEdit ? 'edited' : 'created',
            actorName: user.name,
            summaryText: `${isEdit ? 'Edited' : 'Added'} by ${user.name} (${formatRupees(
              savedExpense.totalPaise
            )}) • ${nowTime}`,
            newTotalPaise: savedExpense.totalPaise,
            createdAt: Date.now(),
          },
        ],
      };

      if (isEdit) {
        setLocalExpenses((prev) =>
          prev.map((e) => (e.id === savedExpense.id ? enrichedExpense : e))
        );
      } else {
        setLocalExpenses((prev) => [enrichedExpense, ...prev]);
      }
      triggerPulse(savedExpense.id, taggedFriendIds);
    }

    setExpenseModalOpen(false);
    setEditingExpense(null);
    setDefaultModalFriendId(null);

    const taggedFriends = (savedExpense.splits || []).filter((s) => s.memberId !== 'you');
    if (savedExpense.type === 'solo' || taggedFriends.length === 0) {
      showToast('Saved', `${savedExpense.title} (${formatRupees(savedExpense.totalPaise)})`);
    } else {
      const friendName = getFirstName(friendsMap[taggedFriends[0].memberId]?.name);
      showToast(
        'Verification Requested',
        `${savedExpense.title} waits for ${friendName}'s confirmation before updating balances.`
      );
      dispatchBrowserNotification(
        `Outlays • ${friendName}`,
        `${user.name} added "${savedExpense.title}" (${formatRupees(savedExpense.totalPaise)})`
      );
    }
  };

  const handleVerifyEntry = async (expenseId, decision) => {
    const target = expenses.find((e) => e.id === expenseId);
    if (!target) return;

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await verifyCloudSharedEntry(expenseId, decision);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        triggerPulse(expenseId, []);
        triggerPushDispatch({ expenseId });
        showToast(
            decision === 'verify'
              ? 'Verified'
              : decision === 'reject'
                ? 'Entry Declined'
                : 'Entry Cancelled',
          target.title
        );
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase6');
          setSqlSetupOpen(true);
        } else {
          showToast('Verification Failed', err.message || 'Could not verify entry.');
        }
      } finally {
        setCloudSyncing(false);
      }
      return;
    }

    if (decision === 'cancel' && !canCancelPendingEntry(target, 'you')) return;
    if ((decision === 'verify' || decision === 'reject') && !canVerifyEntry(target, 'you')) {
      showToast('Approval Required', 'Only the other person can verify this entry.');
      return;
    }

    setLocalExpenses((prev) =>
      prev.map((item) => {
        if (item.id !== expenseId) return item;
        if (decision === 'cancel') {
          return { ...item, verificationStatus: ENTRY_VERIFICATION.VOIDED, awaitingPartyIds: [], isLocked: true };
        }
        if (decision === 'reject') {
          return { ...item, verificationStatus: ENTRY_VERIFICATION.REJECTED, awaitingPartyIds: [], isLocked: true };
        }
        const remaining = (item.awaitingPartyIds || []).filter((id) => id !== 'you');
        const nextStatus = remaining.length === 0 ? ENTRY_VERIFICATION.VERIFIED : ENTRY_VERIFICATION.PENDING;
        return {
          ...item,
          awaitingPartyIds: remaining,
          verifiedByPartyIds: [...(item.verifiedByPartyIds || []), 'you'],
          verificationStatus: nextStatus,
          isLocked: nextStatus === ENTRY_VERIFICATION.VERIFIED,
        };
      })
    );
  };

  const handleDeleteExpense = async (expenseId) => {
    const target = expenses.find((e) => e.id === expenseId);
    const perms = getEntryMutationPermissions(target);
    if (target && !perms.canDelete) {
      showToast('Cannot Delete', perms.reason);
      return;
    }

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await deleteCloudExpense(expenseId);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
      } catch (err) {
        showToast('Delete Failed', err.message || 'Could not remove entry.');
        setCloudSyncing(false);
        return;
      } finally {
        setCloudSyncing(false);
      }
    } else {
      setLocalExpenses((prev) => prev.filter((e) => e.id !== expenseId));
    }

    if (target) {
      showToast('Removed', `Deleted "${target.title}".`);
    }
  };

  const handleSettleUp = (friend, netPaise) => {
    if (netPaise === 0) return;
    setDrawerFriendId(null);
    setSettleTarget({ friend, netPaise });
  };

  const handleSettleMemberSplit = (expense, split) => {
    if (!expense || !split) return;
    const isPayingFriend = split.memberId === 'you';
    const targetFriendId = isPayingFriend ? expense.paidBy : split.memberId;
    const friend = friendsMap[targetFriendId];
    if (!friend) return;

    setDrawerFriendId(null);
    setSettleTarget({
      friend,
      netPaise: isPayingFriend ? -split.amountPaise : split.amountPaise,
      fixedAmountPaise: split.amountPaise,
      sourceExpenseId: expense.id,
      splitMemberId: split.memberId,
      sourceTitle: expense.title,
    });
  };

  const handleSaveUpi = async ({ friendId, upiId, isOwnUpi }) => {
    const clean = (upiId || '').trim();
    if (!clean) return;
    if (isOwnUpi) {
      if (isCloudActive && session?.user?.id) {
        setCloudProfile((prev) => (prev ? { ...prev, upi_id: clean } : prev));
        try {
          await saveCloudMyUpiId(session.user.id, clean);
        } catch {
          // LocalStorage fallback already saved inside SettleUpModal
        }
      } else {
        setLocalUser((prev) => ({ ...prev, upiId: clean }));
      }
    } else if (friendId) {
      if (isCloudActive) {
        setCloudFriends((prev) =>
          prev.map((f) => (f.id === friendId ? { ...f, upiId: clean } : f))
        );
        try {
          await saveCloudFriendUpiId(friendId, clean);
        } catch {
          // Ignore transient failure
        }
      } else {
        setLocalFriends((prev) =>
          prev.map((f) => (f.id === friendId ? { ...f, upiId: clean } : f))
        );
      }
    }
  };

  // Settle overall OR individual split-member share (always asks counterparty verification first)
  const handleConfirmSettle = async ({
    friend,
    netPaise,
    settlePaise,
    method,
    txRef = '',
    upiRef = '',
    sourceExpenseId = null,
    splitMemberId = null,
  }) => {
    const methodLabel = method === 'upi' ? 'UPI' : 'Cash';
    const isPerSplit = Boolean(sourceExpenseId && splitMemberId);

    const check = canInitiateTwoStepSettlement({
      friend,
      netPaise,
      settlePaise,
      method,
      isCloudActive,
    });
    if (!check.allowed) {
      showToast('Cannot Settle', check.reason);
      return;
    }

    const payerIsYou = isPerSplit ? splitMemberId === 'you' : netPaise < 0;

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await createCloudSettlementRequest({
          friendId: friend.id,
          amountPaise: settlePaise,
          method,
          payerIsYou,
          txRef: txRef || null,
          utr: upiRef || null,
          note: isPerSplit
            ? `${methodLabel} split settlement verification`
            : `${methodLabel} 2-step settlement request`,
          sourceExpenseId: isPerSplit ? sourceExpenseId : null,
          splitMemberId: isPerSplit ? splitMemberId : null,
        });
        const reqResult = await fetchCloudSettlementRequests(session.user.id, friends);
        setCloudSettlementRequests(reqResult.requests);
        setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));
        setSettleTarget(null);
        triggerPulse(sourceExpenseId || null, [friend.id]);
        triggerPushDispatch();
        showToast(
          'Verification Requested',
          `Sent ${formatRupees(settlePaise)} (${methodLabel}) request to ${friend.name}. Settles once verified.`
        );
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase5');
          setSqlSetupOpen(true);
        } else {
          showToast('Request Failed', err.message || 'Could not initiate settlement.');
        }
      } finally {
        setCloudSyncing(false);
      }
      return;
    }

    const reqEntry = {
      id: `req-${Date.now()}`,
      friendId: friend.id,
      initiatorActor: 'you',
      awaitingActor: friend.id,
      payerActor: payerIsYou ? 'you' : friend.id,
      recipientActor: payerIsYou ? friend.id : 'you',
      amountPaise: settlePaise,
      method,
      txRef,
      utr: upiRef,
      sourceExpenseId: isPerSplit ? sourceExpenseId : null,
      splitMemberId: isPerSplit ? splitMemberId : null,
      status: SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY,
      createdAt: Date.now(),
    };

    setLocalSettlementRequests((prev) => [reqEntry, ...prev]);
    setLocalNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        actorName: user.name,
        expenseId: isPerSplit ? sourceExpenseId : null,
        action: 'settled',
        title: 'Settlement Verification Requested',
        message: `Sent ${formatRupees(settlePaise)} (${methodLabel}) verification request to ${friend.name}.`,
        amountPaise: settlePaise,
        isRead: false,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
    setSettleTarget(null);
    triggerPulse(sourceExpenseId || null, [friend.id]);
    showToast(
      'Verification Requested',
      `Waiting for ${friend.name}'s verification for ${formatRupees(settlePaise)}.`
    );
  };

  // Step 2 of Two-Step Mutual Approval Settlement (Counterparty approves/declines or Initiator cancels)
  const handleRespondSettlementRequest = async (requestId, decision) => {
    const req = settlementRequests.find((r) => r.id === requestId);
    if (!req) return;
    const friend = friendsMap[req.friendId] || { id: req.friendId, name: 'Friend' };

    if (isCloudActive && session?.user?.id) {
      if (decision === 'simulate_approve') return; // Never allowed in real Cloud Mode
      try {
        setCloudSyncing(true);
        const res = await respondCloudSettlementRequest(requestId, decision);
        const [ledger, reqResult] = await Promise.all([
          fetchCloudLedger(session.user.id),
          fetchCloudSettlementRequests(session.user.id, friends),
        ]);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        setCloudSettlementRequests(reqResult.requests);

        if (decision === 'approve') {
          triggerPulse(res?.expense_id, [friend.id]);
          triggerPushDispatch({ expenseId: res?.expense_id || null });
          showToast(
            'Settlement Approved',
            `Approved ${formatRupees(req.amountPaise)} with ${friend.name}.`
          );
        } else if (decision === 'reject') {
          showToast('Request Declined', `Declined ${friend.name}'s settlement request.`);
        } else {
          showToast('Request Cancelled', `Cancelled settlement request with ${friend.name}.`);
        }
      } catch (err) {
        showToast('Action Failed', err.message || 'Could not update settlement request.');
      } finally {
        setCloudSyncing(false);
      }
      return;
    }

    // Local Offline Demo Mode
    const isDemoSimApprove = decision === 'simulate_approve';
    const effectiveDecision = isDemoSimApprove ? 'approve' : decision;

    if (effectiveDecision === 'cancel' && !canCancelSettlementRequest(req, 'you')) {
      return;
    }
    if (effectiveDecision === 'approve' && !isDemoSimApprove && !canApproveSettlementRequest(req, 'you')) {
      showToast('Approval Required', 'Only the other person can approve this settlement.');
      return;
    }

    if (effectiveDecision === 'cancel' || effectiveDecision === 'reject') {
      const nextStatus =
        effectiveDecision === 'cancel'
          ? SETTLEMENT_REQ_STATUS.CANCELLED
          : SETTLEMENT_REQ_STATUS.REJECTED;
      setLocalSettlementRequests((prev) =>
        prev.map((item) => (item.id === req.id ? { ...item, status: nextStatus } : item))
      );
      showToast(
        effectiveDecision === 'cancel' ? 'Request Cancelled' : 'Request Declined',
        `Settlement request of ${formatRupees(req.amountPaise)} with ${friend.name} was ${
          effectiveDecision === 'cancel' ? 'cancelled' : 'declined'
        }.`
      );
      return;
    }

    const now = new Date();
    const formattedTime = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const methodLabel = req.method === 'upi' ? 'UPI' : 'Cash';
    const payerName = req.payerActor === 'you' ? 'You' : friend.name;
    const recipientName = req.recipientActor === 'you' ? 'You' : friend.name;
    const initiatorName = req.initiatorActor === 'you' ? user.name : friend.name;
    const approverName = isDemoSimApprove ? `${friend.name} (Demo)` : user.name;

    const settlement = {
      id: `settle-${Date.now()}`,
      title: `${payerName} → ${recipientName} (${methodLabel} • 2-Step)`,
      category: 'SETTLED',
      type: 'settlement',
      date: getLocalTodayISO(),
      time: formattedTime,
      createdAt: Date.now(),
      paidBy: req.payerActor,
      recipientId: req.recipientActor,
      totalPaise: req.amountPaise,
      splitMode: 'exact',
      splits: [],
      auditLogs: [
        {
          id: `aud-${Date.now()}`,
          action: 'settled',
          actorName: approverName,
          summaryText: buildTwoStepApprovalSummary({
            initiatorName,
            approverName,
            formattedAmount: formatRupees(req.amountPaise),
            methodLabel,
            timeLabel: formattedTime,
            utr: req.utr,
          }),
          newTotalPaise: req.amountPaise,
          createdAt: Date.now(),
        },
      ],
    };

    setLocalSettlementRequests((prev) =>
      prev.map((item) =>
        item.id === req.id
          ? { ...item, status: SETTLEMENT_REQ_STATUS.APPROVED, expenseId: settlement.id }
          : item
      )
    );
    if (req.sourceExpenseId && req.splitMemberId) {
      const settledNow = Date.now();
      setLocalExpenses((prev) => [
        settlement,
        ...prev.map((exp) =>
          exp.id === req.sourceExpenseId
            ? {
                ...exp,
                splits: (exp.splits || []).map((s) =>
                  s.memberId === req.splitMemberId
                    ? { ...s, isSettled: true, settledAt: settledNow, settlementExpenseId: settlement.id }
                    : s
                ),
                auditLogs: [
                  ...(exp.auditLogs || []),
                  {
                    id: `aud-settle-${settledNow}`,
                    action: 'settled',
                    actorName: approverName,
                    summaryText: `Settled ${formatRupees(req.amountPaise)} (${methodLabel}) • ${formattedTime}`,
                    newTotalPaise: req.amountPaise,
                    createdAt: settledNow,
                  },
                ],
              }
            : exp
        ),
      ]);
    } else {
      setLocalExpenses((prev) =>
        reconcileSettledSplitsForFriend({
          expenses: [settlement, ...prev],
          friendId: friend.id,
          payerActor: req.payerActor,
          recipientActor: req.recipientActor,
          amountPaise: req.amountPaise,
          summaryText: `Settled ${formatRupees(req.amountPaise)} (${methodLabel}) • ${formattedTime}`,
        })
      );
    }
    setLocalNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        actorName: approverName,
        expenseId: settlement.id,
        action: 'settled',
        title: '✅ 2-Step Settlement Approved',
        message: `Both parties approved ${formatRupees(req.amountPaise)} (${methodLabel}) with ${friend.name}.`,
        amountPaise: req.amountPaise,
        isRead: false,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
    triggerPulse(settlement.id, [friend.id]);
    showToast(
      '✅ 2-STEP SETTLEMENT APPROVED',
      `Both parties approved ${formatRupees(req.amountPaise)} with ${friend.name}.`
    );
  };

  const handleNotifyFriend = async (friend, customMessage = '') => {
    if (!friend) return;
    if (isCloudActive && session?.user?.id) {
      const res = await sendCloudSettlementReminder({
        friendId: friend.id,
        customMessage,
      });
      setCloudReminderQuota({
        used: Number(res?.used) || 0,
        remaining: Number(res?.remaining ?? 0),
        limit: Number(res?.limit) || MONTHLY_REMINDER_LIMIT,
      });
      triggerPushDispatch();
      showToast(
        'Notification Sent',
        `Reminded ${getFirstName(friend.name)} (${res?.remaining ?? 0}/${res?.limit || MONTHLY_REMINDER_LIMIT} left this month).`
      );
      return;
    }

    if (localReminderQuota.remaining <= 0) {
      throw new Error(`Monthly limit reached (${MONTHLY_REMINDER_LIMIT}/${MONTHLY_REMINDER_LIMIT} reminders used this month).`);
    }
    const nowTs = Date.now();
    setLocalReminderTimestamps((prev) => [...prev, nowTs]);
    setLocalNotifications((prev) => [
      {
        id: `notif-rem-${nowTs}`,
        actorName: user.name,
        expenseId: null,
        action: 'reminder',
        title: 'Settlement Reminder',
        message: customMessage
          ? `${user.name}: ${customMessage}`
          : `${user.name} sent a payment settlement reminder to ${getFirstName(friend.name)}.`,
        amountPaise: Math.abs(ledgerSummary.byFriend[friend.id]?.netPaise ?? 0),
        isRead: false,
        createdAt: nowTs,
      },
      ...prev,
    ]);
    const nextRemaining = Math.max(0, localReminderQuota.remaining - 1);
    showToast(
      'Notification Sent',
      `Reminded ${getFirstName(friend.name)} (${nextRemaining}/${MONTHLY_REMINDER_LIMIT} left this month).`
    );
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    try {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
    } finally {
      setDeferredInstallPrompt(null);
    }
  };

  const handleAddFriend = async (newFriend) => {
    if (!newFriend?.linkedUserId) {
      showToast(
        'Verified Users Only',
        'Only registered Outlays users can be added.'
      );
      return;
    }

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        const created = await addCloudFriend(session.user.id, newFriend);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        triggerPulse(null, [created.id]);
        showToast(
          'Friend Added',
          `${created.name} added to your friends.`
        );
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase2');
          setSqlSetupOpen(true);
        } else {
          showToast('Could Not Add Friend', err.message || 'Could not add friend.');
        }
      } finally {
        setCloudSyncing(false);
      }
    }
  };

  const handleRemoveFriend = async (friend) => {
    if (!friend?.id) return;
    const friendNet = ledgerSummary.byFriend[friend.id]?.netPaise ?? 0;
    if (friendNet !== 0) {
      showToast(
        'Settle Balance First',
        `Settle ${formatRupees(Math.abs(friendNet))} with ${friend.name} before unfriending.`
      );
      return;
    }
    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await removeCloudFriend(friend.id);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        setDrawerFriendId((prev) => (prev === friend.id ? null : prev));
        setSettleTarget((prev) => (prev?.friend?.id === friend.id ? null : prev));
        showToast('Friend Removed', `Removed ${friend.name} from your friends list.`);
      } catch (err) {
        showToast('Remove Failed', err.message || 'Could not remove friend.');
      } finally {
        setCloudSyncing(false);
      }
    } else {
      setLocalFriends((prev) => prev.filter((f) => f.id !== friend.id));
      setDrawerFriendId((prev) => (prev === friend.id ? null : prev));
      setSettleTarget((prev) => (prev?.friend?.id === friend.id ? null : prev));
      showToast('Friend Removed', `Removed ${friend.name} from your friends list.`);
    }
  };

  const handleMarkOneRead = async (notifId) => {
    if (isCloudActive) {
      setCloudNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n))
      );
      await markCloudNotificationRead(notifId);
    } else {
      setLocalNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n))
      );
    }
  };

  const handleMarkAllRead = async () => {
    if (isCloudActive && session?.user?.id) {
      setCloudNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await markAllCloudNotificationsRead(session.user.id);
    } else {
      setLocalNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    }
  };

  const handleEnableBrowserAlerts = async () => {
    const result = await enableDevicePushNotifications(
      isCloudActive ? session?.user?.id : null
    );
    if (result.permission) {
      setBrowserPermission(result.permission);
    } else {
      setBrowserPermission(getBrowserNotificationPermission());
    }
    if (result.subscribed) {
      setPushSubscribed(true);
      showToast(
        'Push Alerts Enabled',
        'Expense and settlement alerts will be pushed directly to this device.'
      );
    } else if (result.ok) {
      dispatchBrowserNotification(
        'Outlays Alerts Active',
        'You will receive alerts for expenses and settlements.'
      );
      if (result.reason) {
        showToast('Alerts Enabled', result.reason);
      }
    } else if (result.reason) {
      showToast('Notifications', result.reason);
    }
  };

  const handleCompleteOnboarding = async (fields) => {
    if (!session?.user?.id) return;
    try {
      const { profile, claimedCount } = await completeOnboardingProfile(session.user.id, fields);
      setCloudProfile(profile);
      const [ledger, notifs] = await Promise.all([
        fetchCloudLedger(session.user.id),
        fetchCloudNotifications(session.user.id),
      ]);
      const reqResult = await fetchCloudSettlementRequests(session.user.id, ledger.friends);
      setCloudFriends(ledger.friends);
      setCloudExpenses(ledger.expenses);
      setNeedsPhase3Migration(Boolean(ledger.needsPhase3Migration));
      setCloudNotifications(notifs);
      setCloudSettlementRequests(reqResult.requests);
      setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));
      if (fields.isProfileUpdate) {
        showToast('Profile Updated', `Saved changes for ${profile.display_name}`);
      } else if (claimedCount > 0) {
        showToast(
          'Friends Linked',
          `Found & linked ${claimedCount} shared friend ledger${claimedCount > 1 ? 's' : ''}!`
        );
      } else {
        showToast('Welcome to Outlays', `Signed in as ${profile.display_name}`);
      }
    } catch (err) {
      if (isSchemaMissingError(err)) {
        setSqlInitialTab('phase2');
        setSqlSetupOpen(true);
      } else {
        throw err;
      }
    }
  };

  const handleSignOut = async () => {
    await unsubscribePushOnDevice(session?.user?.id || null);
    setPushSubscribed(false);
    if (supabase) {
      await supabase.auth.signOut();
    }
    setDrawerFriendId(null);
  };

  const openNewExpense = (friendId = null) => {
    setEditingExpense(null);
    setDefaultModalFriendId(friendId);
    setExpenseModalOpen(true);
  };

  const openEditExpense = (expense) => {
    setEditingExpense(expense);
    setDefaultModalFriendId(null);
    setExpenseModalOpen(true);
  };

  // Gate 1 & 2.5: Auth loading or initial account sync splash in Cloud Mode
  if (cloudGate === 'connecting' || cloudGate === 'syncing') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black px-5">
        <div className="text-center">
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Outlays
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            {cloudGate === 'syncing' ? 'Loading your ledger...' : 'Connecting...'}
          </p>
        </div>
      </div>
    );
  }

  // Gate 2.6: Clean retry/recovery screen if initial profile fetch failed
  if (cloudGate === 'sync_error') {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-black px-5">
        <div className="ambient-card-neutral w-full max-w-sm rounded-[26px] p-6 text-center">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Outlays
          </h1>
          <p className="mt-2 text-xs text-zinc-400">
            {profileLoadError || 'Could not load your account right now.'}
          </p>
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={() => syncCloudState(session)}
              className="brutal-btn w-full rounded-full bg-white py-3 text-sm font-bold text-black hover:opacity-90"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full rounded-full border border-white/15 py-2.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Gate 2: Auth Screen when Cloud Mode is active and not logged in
  if (cloudGate === 'auth') {
    return <AuthScreen />;
  }

  // Gate 3: Onboarding Screen if signed in & schema exists & profile missing or not onboarded yet
  if (cloudGate === 'onboarding') {
    return (
      <OnboardingModal
        userId={session.user.id}
        initialEmail={session.user.email || ''}
        initialPhone={session.user.phone || ''}
        initialName={
          cloudProfile?.display_name && cloudProfile.display_name !== 'New User'
            ? cloudProfile.display_name
            : session.user.user_metadata?.full_name || ''
        }
        initialAvatarUrl={cloudProfile?.avatar_url || googleAvatarUrl}
        googleAvatarUrl={googleAvatarUrl}
        isCloudActive
        onComplete={handleCompleteOnboarding}
      />
    );
  }

  return (
    <div className="min-h-[100dvh] bg-black text-white">
      <NotificationToast toast={toast} onDismiss={() => setToast(null)} />

      <div className="mx-auto flex min-h-[100dvh] max-w-6xl justify-center gap-6 px-0 sm:px-4 sm:py-4 lg:px-6 lg:py-6">
        {/* Desktop Left Navigation Rail (lg+) */}
        <aside className="hidden lg:flex lg:w-56 xl:w-60 lg:shrink-0 lg:flex-col lg:justify-between lg:sticky lg:top-6 lg:h-[calc(100dvh-3rem)]">
          <div className="space-y-6">
            <div className="px-2">
              <h1 className="font-display text-[26px] font-bold tracking-tight leading-none text-white">
                Outlays
              </h1>
            </div>

            <nav className="space-y-1.5" aria-label="Desktop Navigation">
              <button
                type="button"
                onClick={() => setActiveTab('feed')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] font-medium transition-colors ${
                  activeTab === 'feed'
                    ? 'bg-white text-black font-semibold'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Home className="h-4 w-4" />
                <span>Feed</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('friends')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] font-medium transition-colors ${
                  activeTab === 'friends'
                    ? 'bg-white text-black font-semibold'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Users className="h-4 w-4" />
                <span>Friends</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('insights')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] font-medium transition-colors ${
                  activeTab === 'insights'
                    ? 'bg-white text-black font-semibold'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <BarChart3 className="h-4 w-4" />
                <span>Insights</span>
              </button>

              <button
                type="button"
                onClick={() => setNotifModalOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-[15px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <span className="flex items-center gap-3">
                  <Bell className="h-4 w-4" />
                  <span>Activity</span>
                </span>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-white px-2 py-0.5 font-mono-num text-[11px] font-bold text-black">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => openNewExpense(null)}
              className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-[15px] font-bold text-black transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              <span>Add Expense</span>
            </button>

            {deferredInstallPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] py-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.08]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install App</span>
              </button>
            )}
          </div>

          {/* Desktop Profile Card Footer */}
          <div className="ambient-card-neutral flex items-center justify-between gap-2 rounded-[22px] p-3.5">
            <button
              type="button"
              onClick={() => setEditProfileOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
              title="Profile"
            >
              <FunkyLogo
                avatarId={user.avatarId}
                avatarUrl={user.avatarUrl}
                accentColor="#FFFFFF"
                size={38}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {getFirstName(user.name, 'You')}
                </p>
                <p className="truncate font-mono-num text-[11px] text-zinc-400">{user.handle}</p>
              </div>
            </button>
          </div>
        </aside>

        {/* Main Adaptive Shell */}
        <div className="relative flex min-h-[100dvh] w-full flex-1 flex-col bg-black sm:max-w-xl md:max-w-2xl sm:min-h-[calc(100dvh-2rem)] sm:rounded-[28px] sm:border sm:border-white/[0.08] lg:min-h-[calc(100dvh-3rem)]">
          {/* Desktop Top Utility Bar with Settled Toggle on Right */}
          <div className="hidden lg:flex items-center justify-between border-b border-white/[0.08] px-5 py-3">
            <span className="font-display text-sm font-semibold text-zinc-400">
              {activeTab === 'feed'
                ? 'Ledger'
                : activeTab === 'insights'
                  ? 'Insights'
                  : 'Friends'}
            </span>
            <button
              type="button"
              onClick={() => setShowSettledExpenses((prev) => !prev)}
              aria-pressed={showSettledExpenses}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showSettledExpenses
                  ? 'border-white bg-white text-black'
                  : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:border-white/30 hover:text-white'
              }`}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
              <span>Settled ({settledExpensesList.length})</span>
            </button>
          </div>

          {/* Mobile & Tablet Header */}
          <header className="safe-top sticky top-0 z-20 flex items-center justify-between bg-black/95 px-5 pb-3.5 backdrop-blur-md sm:rounded-t-[28px] lg:hidden">
            <h1 className="font-display text-2xl font-bold tracking-tight leading-none text-white">
              Outlays
            </h1>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSettledExpenses((prev) => !prev)}
                aria-pressed={showSettledExpenses}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  showSettledExpenses
                    ? 'border-white bg-white text-black'
                    : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:text-white'
                }`}
                title="Toggle settled expenses"
              >
                <Check className="h-3 w-3" strokeWidth={2.5} />
                <span>Settled</span>
              </button>

              <button
                type="button"
                onClick={() => setNotifModalOpen(true)}
                className="relative rounded-full p-2 text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                title="Activity"
                aria-label="Notifications"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-white" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setEditProfileOpen(true)}
                className="rounded-full border border-white/15 p-0.5 transition-colors hover:border-white/40"
                title="Profile"
                aria-label="Profile"
              >
                <FunkyLogo
                  avatarId={user.avatarId}
                  avatarUrl={user.avatarUrl}
                  accentColor="#FFFFFF"
                  size={28}
                />
              </button>
            </div>
          </header>

          {/* Bigger Stories Bar (First Name Only) */}
          <StoriesBar
            user={user}
            friends={friends}
            ledgerSummary={ledgerSummary}
            activeFriendId={drawerFriendId}
            pulsingFriendIds={pulsingFriendIds}
            onSelectFriend={(fid) => setDrawerFriendId(fid)}
            onOpenProfile={() => setEditProfileOpen(true)}
            onResetFilter={() => {
              setDrawerFriendId(null);
              setActiveTab('feed');
              setFilterType('ALL');
            }}
            onOpenAddFriend={() => setAddFriendOpen(true)}
          />

          {/* Main Scrollable Content */}
          <main className="flex-1 pb-24 lg:pb-6">
            {activeTab === 'feed' ? (
              <>
                {/* 60-30-10 Summary Strip with Green/Red Numbers */}
                <section
                  aria-label="Balances"
                  className="grid grid-cols-3 gap-2.5 px-4 pt-4"
                >
                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-neutral brutal-card-hover min-w-0 rounded-[22px] p-3.5 text-left sm:p-4"
                  >
                    <span className="block text-xs font-medium text-zinc-400">
                      Spent
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[17px] font-bold text-white sm:text-[19px]">
                      {formatRupees(ledgerSummary.myTrueSpendPaise, { rounded: true })}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-lime brutal-card-hover min-w-0 rounded-[22px] p-3.5 text-left sm:p-4"
                  >
                    <span className="block text-xs font-medium text-zinc-400">
                      Owed
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[17px] font-bold text-[#4ADE80] sm:text-[19px]">
                      +{formatRupees(ledgerSummary.totalToReceivePaise, { rounded: true })}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-red brutal-card-hover min-w-0 rounded-[22px] p-3.5 text-left sm:p-4"
                  >
                    <span className="block text-xs font-medium text-zinc-400">
                      You owe
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[17px] font-bold text-[#F87171] sm:text-[19px]">
                      -{formatRupees(ledgerSummary.totalToPayPaise, { rounded: true })}
                    </p>
                  </button>
                </section>

                {/* Pending Mutual Settlement Approvals */}
                {pendingSettlementRequests.length > 0 && (
                  <section
                    aria-label="Pending Settlement Approvals"
                    className="space-y-2.5 px-4 pt-3.5"
                  >
                    {pendingSettlementRequests.map((req) => {
                      const f = friendsMap[req.friendId] || {
                        id: req.friendId,
                        name: 'Friend',
                      };
                      const first = getFirstName(f.name);
                      const youApprove = canApproveSettlementRequest(req, 'you');
                      const methodLabel = req.method === 'upi' ? 'UPI' : 'Cash';
                      const payerLabel = req.payerActor === 'you' ? 'You' : first;
                      const receiverLabel = req.recipientActor === 'you' ? 'You' : first;

                      return (
                        <div
                          key={req.id}
                          className="rounded-[22px] border border-white/20 bg-white/[0.05] p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-xs font-semibold text-white">
                              <Clock className="h-4 w-4 text-zinc-300" />
                              <span>
                                {youApprove
                                  ? `Approve settlement · ${first}`
                                  : `Waiting for ${first}`}
                              </span>
                            </span>
                            <span className="font-mono-num text-base font-bold text-white">
                              {formatRupees(req.amountPaise)}
                            </span>
                          </div>

                          <p className="mt-1 text-xs text-zinc-400">
                            {payerLabel} → {receiverLabel} · {methodLabel}
                            {req.utr ? ` · ${req.utr}` : ''}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-2">
                            {youApprove ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRespondSettlementRequest(req.id, 'approve')
                                  }
                                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black hover:opacity-90"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Approve &amp; Settle</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRespondSettlementRequest(req.id, 'reject')
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>Decline</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRespondSettlementRequest(req.id, 'cancel')
                                }
                                className="inline-flex items-center justify-center rounded-full border border-white/15 px-4 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}

                {/* Filter Pills + Search */}
                <section className="flex flex-col gap-2.5 px-4 pt-3.5 sm:flex-row sm:items-center">
                  <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                    {[
                      { id: 'ALL', label: 'All' },
                      { id: 'PENDING', label: 'Pending' },
                      { id: 'SPLIT', label: 'Split' },
                      { id: 'SOLO', label: 'Solo' },
                    ].map((pill) => {
                      const active = filterType === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setFilterType(pill.id)}
                          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-white text-black font-semibold'
                              : 'bg-white/[0.06] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search..."
                      className="w-full rounded-full border border-white/[0.08] bg-[#0F0F13] py-2 pl-9 pr-8 text-sm text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                        aria-label="Clear search"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </section>

                {/* Settled Expenses Section (shown ONLY when Settled toggle in nav bar right side is ON) */}
                {showSettledExpenses && (
                  <section aria-label="Settled Expenses" className="mt-4 space-y-2.5 px-4">
                    <div className="flex items-center justify-between px-1">
                      <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#4ADE80]">
                        Settled Expenses ({settledExpensesList.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSettledExpenses(false)}
                        className="text-xs text-zinc-400 hover:text-white"
                      >
                        Hide
                      </button>
                    </div>
                    {settledExpensesList.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-white/10 p-5 text-center text-xs text-zinc-500">
                        No settled expenses yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {settledExpensesList.map((expense) => (
                          <FeedCard
                            key={expense.id}
                            expense={expense}
                            friendsMap={friendsMap}
                            pendingRequests={pendingSettlementRequests}
                            showDateBadge
                            isPulsing={pulsingExpenseIds.includes(expense.id)}
                            onEdit={openEditExpense}
                            onDelete={handleDeleteExpense}
                            onVerifyEntry={handleVerifyEntry}
                            onSettleMemberSplit={handleSettleMemberSplit}
                            onRespondSettlementRequest={handleRespondSettlementRequest}
                            onSelectFriend={(fid) => setDrawerFriendId(fid)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Pinned Verification Requests (shown at top until Verified or Declined) */}
                {topVerificationExpenses.length > 0 && (
                  <section aria-label="Pending Verifications" className="mt-4 space-y-2.5 px-4">
                    <span className="block px-1 font-display text-xs font-semibold uppercase tracking-wider text-amber-300">
                      Verify Expense{topVerificationExpenses.length > 1 ? 's' : ''} ({topVerificationExpenses.length})
                    </span>
                    <div className="space-y-2.5">
                      {topVerificationExpenses.map((expense) => (
                        <FeedCard
                          key={expense.id}
                          expense={expense}
                          friendsMap={friendsMap}
                          pendingRequests={pendingSettlementRequests}
                          showDateBadge
                          isPulsing={pulsingExpenseIds.includes(expense.id)}
                          onEdit={openEditExpense}
                          onDelete={handleDeleteExpense}
                          onVerifyEntry={handleVerifyEntry}
                          onSettleMemberSplit={handleSettleMemberSplit}
                          onRespondSettlementRequest={handleRespondSettlementRequest}
                          onSelectFriend={(fid) => setDrawerFriendId(fid)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Date-Wise Feed */}
                <section aria-label="Expense Feed" className="mt-4 space-y-5 px-4">
                  {groupedFeed.length === 0 && topVerificationExpenses.length === 0 ? (
                    <div className="brutal-card rounded-[24px] p-10 text-center">
                      <p className="text-base font-semibold text-white">No entries yet</p>
                      <button
                        type="button"
                        onClick={() => openNewExpense(null)}
                        className="brutal-btn mt-4 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black hover:opacity-90"
                      >
                        <Plus className="h-4 w-4" strokeWidth={2.5} />
                        <span>Add Expense</span>
                      </button>
                    </div>
                  ) : (
                    groupedFeed.map((group) => (
                      <div key={group.date} className="space-y-2.5">
                        <div className="sticky top-[56px] z-10 flex items-center justify-between bg-black/95 px-1 py-1.5 backdrop-blur lg:top-0">
                          <span className="font-display text-sm font-semibold text-zinc-300">
                            {formatDateShort(group.date)}
                          </span>
                          <span className="font-mono-num text-xs text-zinc-500">
                            {formatRupees(group.dayTrueSpendPaise, { rounded: true })}
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          {group.items.map((expense) => (
                            <FeedCard
                              key={expense.id}
                              expense={expense}
                              friendsMap={friendsMap}
                              pendingRequests={pendingSettlementRequests}
                              isPulsing={pulsingExpenseIds.includes(expense.id)}
                              onEdit={openEditExpense}
                              onDelete={handleDeleteExpense}
                              onVerifyEntry={handleVerifyEntry}
                              onSettleMemberSplit={handleSettleMemberSplit}
                              onRespondSettlementRequest={handleRespondSettlementRequest}
                              onSelectFriend={(fid) => setDrawerFriendId(fid)}
                            />
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </section>
              </>
            ) : activeTab === 'insights' ? (
              <InsightsView
                friends={friends}
                expenses={expenses}
                friendsMap={friendsMap}
                ledgerSummary={ledgerSummary}
                onSelectFriend={(fid) => setDrawerFriendId(fid)}
                onExportToast={(header, msg) => showToast(header, msg)}
              />
            ) : (
              /* Friends Directory Tab */
              <section className="space-y-4 p-4">
                <div className="flex items-center justify-between px-1">
                  <h2 className="font-display text-base font-semibold text-white">
                    Friends ({sortedFriends.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setAddFriendOpen(true)}
                    className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:opacity-90"
                  >
                    + Add
                  </button>
                </div>

                {sortedFriends.length === 0 ? (
                  <div className="brutal-card rounded-[24px] p-8 text-center text-sm text-zinc-500">
                    No friends yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {sortedFriends.map((friend) => {
                      const s = ledgerSummary.byFriend[friend.id] || { netPaise: 0 };
                      return (
                        <button
                          key={friend.id}
                          type="button"
                          onClick={() => setDrawerFriendId(friend.id)}
                          className="brutal-card brutal-card-hover flex w-full items-center justify-between gap-2 rounded-[22px] p-3.5 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="shrink-0 rounded-full border border-white/20 p-[2px]">
                              <FunkyLogo
                                avatarId={friend.avatarId}
                                avatarUrl={friend.avatarUrl}
                                accentColor="#E4E4E7"
                                size={42}
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-[15px] font-semibold text-white">
                                {friend.name}
                              </p>
                              <p className="truncate font-mono-num text-xs text-zinc-500">
                                {friend.handle}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={`font-mono-num text-sm font-bold ${
                                s.netPaise > 0
                                  ? 'text-[#4ADE80]'
                                  : s.netPaise < 0
                                    ? 'text-[#F87171]'
                                    : 'text-zinc-500'
                              }`}
                            >
                              {s.netPaise === 0
                                ? '₹0'
                                : formatRupees(s.netPaise, { signed: true, rounded: true })}
                            </span>
                            <ArrowRight className="h-4 w-4 text-zinc-600" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </main>

          {/* Bottom Docked Navigation (Phones & Tablets < lg) */}
          <nav
            aria-label="Primary Navigation"
            className="safe-bottom fixed bottom-0 left-0 right-0 z-30 mx-auto flex w-full items-center justify-around border-t border-white/[0.08] bg-black/95 px-4 pt-2.5 backdrop-blur-md sm:sticky sm:max-w-xl md:max-w-2xl sm:rounded-b-[28px] lg:hidden"
          >
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl px-4 py-1.5 transition-colors ${
                activeTab === 'feed'
                  ? 'bg-white text-black font-semibold'
                  : 'text-zinc-500 hover:text-white'
              }`}
              aria-label="Feed"
            >
              <Home className="h-5 w-5" />
              <span className="text-[11px] leading-none">Feed</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('insights')}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl px-4 py-1.5 transition-colors ${
                activeTab === 'insights'
                  ? 'bg-white text-black font-semibold'
                  : 'text-zinc-500 hover:text-white'
              }`}
              aria-label="Insights"
            >
              <BarChart3 className="h-5 w-5" />
              <span className="text-[11px] leading-none">Insights</span>
            </button>

            <button
              type="button"
              onClick={() => openNewExpense(null)}
              className="brutal-btn flex h-12 w-12 items-center justify-center rounded-full bg-white text-black shadow-lg transition-transform"
              aria-label="Add Expense"
              title="Add Expense"
            >
              <Plus className="h-5 w-5" strokeWidth={2.5} />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('friends')}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl px-4 py-1.5 transition-colors ${
                activeTab === 'friends'
                  ? 'bg-white text-black font-semibold'
                  : 'text-zinc-500 hover:text-white'
              }`}
              aria-label="Friends"
            >
              <Users className="h-5 w-5" />
              <span className="text-[11px] leading-none">Friends</span>
            </button>
          </nav>
        </div>

        {/* Desktop Companion Side Panel */}
        <DiagnosticsPanel
          friends={friends}
          ledgerSummary={ledgerSummary}
          onSelectFriend={(fid) => setDrawerFriendId(fid)}
        />
      </div>

      {/* Modals & Drawers */}
      <ExpenseModal
        isOpen={expenseModalOpen}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
          setExpenseModalStep(1);
        }}
        onSave={handleSaveExpense}
        user={user}
        friends={friends}
        editingExpense={editingExpense}
        defaultFriendId={defaultModalFriendId}
        step={expenseModalStep}
        onStepChange={setExpenseModalStep}
        isSaving={cloudSyncing}
      />

      <FriendDrawer
        friend={activeDrawerFriend}
        stats={activeDrawerFriend ? ledgerSummary.byFriend[activeDrawerFriend.id] : null}
        sharedExpenses={activeDrawerExpenses}
        pendingRequests={pendingSettlementRequests}
        friendsMap={friendsMap}
        onClose={() => setDrawerFriendId(null)}
        onSettleUp={handleSettleUp}
        onRespondSettlementRequest={handleRespondSettlementRequest}
        onVerifyEntry={handleVerifyEntry}
        onSettleMemberSplit={handleSettleMemberSplit}
        onRemoveFriend={handleRemoveFriend}
        onNotifyFriend={handleNotifyFriend}
        reminderQuota={activeReminderQuota}
        isCloudActive={isCloudActive}
        onEditExpense={(exp) => {
          setDrawerFriendId(null);
          openEditExpense(exp);
        }}
        onDeleteExpense={handleDeleteExpense}
      />

      <AddFriendModal
        isOpen={addFriendOpen}
        onClose={() => setAddFriendOpen(false)}
        onAddFriend={handleAddFriend}
        isCloudActive={isCloudActive}
      />

      {editProfileOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80">
          <OnboardingModal
            userId={isCloudActive ? session?.user?.id : null}
            initialEmail={
              isCloudActive ? session?.user?.email || cloudProfile?.email || '' : ''
            }
            initialPhone={
              isCloudActive
                ? cloudProfile?.phone || session?.user?.phone || ''
                : ''
            }
            initialUpiId={user.upiId || ''}
            initialName={user.name}
            initialHandle={user.handle}
            initialAvatarId={user.avatarId}
            initialAvatarUrl={user.avatarUrl || null}
            googleAvatarUrl={isCloudActive ? googleAvatarUrl : null}
            initialAccentColor="#FFFFFF"
            isEditing
            isCloudActive={isCloudActive}
            pushSubscribed={pushSubscribed}
            pushSupportState={pushSupportState}
            onEnablePush={handleEnableBrowserAlerts}
            onClose={() => setEditProfileOpen(false)}
            onSignOut={isCloudActive ? handleSignOut : null}
            onComplete={async (fields) => {
              if (isCloudActive) {
                await handleCompleteOnboarding(fields);
              } else {
                setLocalUser((prev) => ({
                  ...prev,
                  name: fields.displayName,
                  upiId: fields.upiId || '',
                  avatarId: fields.avatarId,
                  avatarUrl: fields.avatarUrl || null,
                  accentColor: '#FFFFFF',
                }));
                showToast('Profile Updated', `Updated profile for ${fields.displayName}`);
              }
              setEditProfileOpen(false);
            }}
          />
        </div>
      )}

      <NotificationCenterModal
        isOpen={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkAllRead={handleMarkAllRead}
        onMarkOneRead={handleMarkOneRead}
        browserPermission={browserPermission}
        pushSupportState={pushSupportState}
        pushSubscribed={pushSubscribed}
        onEnableBrowserAlerts={handleEnableBrowserAlerts}
      />

      <SettleUpModal
        isOpen={Boolean(settleTarget)}
        friend={settleTarget?.friend || null}
        user={user}
        netPaise={settleTarget?.netPaise || 0}
        fixedAmountPaise={settleTarget?.fixedAmountPaise || null}
        sourceExpenseId={settleTarget?.sourceExpenseId || null}
        splitMemberId={settleTarget?.splitMemberId || null}
        sourceTitle={settleTarget?.sourceTitle || ''}
        onClose={() => setSettleTarget(null)}
        onConfirmSettle={handleConfirmSettle}
        onSaveUpi={handleSaveUpi}
      />

      <SqlSetupModal
        isOpen={sqlSetupOpen}
        initialTab={sqlInitialTab}
        onClose={() => setSqlSetupOpen(false)}
        onRetrySync={() => syncCloudState(session)}
      />
    </div>
  );
}
