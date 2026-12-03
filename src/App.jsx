import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  RotateCcw,
  Plus,
  Home,
  Users,
  X,
  ArrowRight,
  LogOut,
  Cloud,
  HardDrive,
  Bell,
  Radio,
  BarChart3,
  Download,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import {
  INITIAL_USER,
  createDemoFriends,
  createDemoExpenses,
  createDemoNotifications,
  getLocalTodayISO,
} from './data/demoData.js';
import {
  computeLedgerSummary,
  groupExpensesByDate,
  formatDateShort,
  formatRupees,
  analyzeExpenseForYou,
} from './engine/ledger.js';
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
  saveCloudMyUpiId,
  saveCloudFriendUpiId,
  fetchCloudSettlementRequests,
  createCloudSettlementRequest,
  respondCloudSettlementRequest,
  isSchemaMissingError,
} from './lib/cloudAdapter.js';
import {
  subscribeToSplitFeedRealtime,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  dispatchBrowserNotification,
} from './lib/realtimeSync.js';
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
  USER: 'splitfeed_phase1_user_v1',
  FRIENDS: 'splitfeed_phase1_friends_v1',
  EXPENSES: 'splitfeed_phase1_expenses_v1',
  NOTIFICATIONS: 'splitfeed_phase3_notifications_v1',
  SETTLEMENT_REQUESTS: 'splitfeed_phase5_settlement_requests_v1',
  MODE: 'splitfeed_data_mode_v2',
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
  // Mode: 'cloud' (Supabase) or 'local' (Offline Demo/Mock Fallback)
  const [dataMode, setDataMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    if (urlMode === 'local') return 'local';
    if (urlMode === 'cloud' && isSupabaseConfigured) return 'cloud';
    if (
      isSupabaseConfigured &&
      (params.has('code') || window.location.hash.includes('access_token='))
    ) {
      return 'cloud';
    }
    if (!isSupabaseConfigured) return 'local';
    const saved = localStorage.getItem(STORAGE_KEYS.MODE);
    return saved === 'local' ? 'local' : 'cloud';
  });

  // Supabase Auth & Profile State
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [session, setSession] = useState(null);
  const [cloudProfile, setCloudProfile] = useState(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [sqlSetupOpen, setSqlSetupOpen] = useState(false);
  const [sqlInitialTab, setSqlInitialTab] = useState('phase2');
  const [needsPhase3Migration, setNeedsPhase3Migration] = useState(false);
  const [needsPhase5Migration, setNeedsPhase5Migration] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Local Mode State
  const [localUser, setLocalUser] = useState(() =>
    loadObjectFromStorage(STORAGE_KEYS.USER, INITIAL_USER)
  );
  const [localFriends, setLocalFriends] = useState(() =>
    loadFromStorage(STORAGE_KEYS.FRIENDS, createDemoFriends)
  );
  const [localExpenses, setLocalExpenses] = useState(() =>
    loadFromStorage(STORAGE_KEYS.EXPENSES, createDemoExpenses)
  );
  const [localNotifications, setLocalNotifications] = useState(() =>
    loadFromStorage(STORAGE_KEYS.NOTIFICATIONS, createDemoNotifications)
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

  // Navigation & filter state
  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'friends'
  const [filterType, setFilterType] = useState('ALL'); // 'ALL' | 'SOLO' | 'SPLIT' | 'SETTLEMENTS'
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerFriendId, setDrawerFriendId] = useState(null);

  // Modals & notifications
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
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

  const isMainShellReady = !(
    dataMode === 'cloud' &&
    isSupabaseConfigured &&
    (authLoading ||
      !session ||
      (!sqlSetupOpen && !cloudSyncing && (!cloudProfile || !cloudProfile.onboarded)))
  );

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
      localStorage.setItem(STORAGE_KEYS.MODE, dataMode);
    } catch {
      // Ignore
    }
  }, [dataMode]);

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
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session || null);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession || null);
      if (!nextSession) {
        setCloudProfile(null);
        setCloudFriends([]);
        setCloudExpenses([]);
        setCloudNotifications([]);
        setCloudSettlementRequests([]);
        setRealtimeConnected(false);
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
      try {
        const profile = await fetchMyProfile(activeSession.user.id);
        setCloudProfile(profile);

        if (profile?.onboarded) {
          const claimed = await claimShadowProfiles();
          if (claimed > 0) {
            showToast(
              '🔗 SHADOW LEDGER LINKED',
              `Automatically linked ${claimed} friend ledger${claimed > 1 ? 's' : ''} to your account!`
            );
          }
          const [ledger, notifs] = await Promise.all([
            fetchCloudLedger(activeSession.user.id),
            fetchCloudNotifications(activeSession.user.id),
          ]);
          const reqResult = await fetchCloudSettlementRequests(
            activeSession.user.id,
            ledger.friends
          );
          setCloudFriends(ledger.friends);
          setCloudExpenses(ledger.expenses);
          setNeedsPhase3Migration(Boolean(ledger.needsPhase3Migration));
          setCloudNotifications(notifs);
          setCloudSettlementRequests(reqResult.requests);
          setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));
        }
        setSqlSetupOpen(false);
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase2');
          setSqlSetupOpen(true);
        } else {
          showToast('⚠️ SYNC ERROR', err.message || 'Could not sync with Supabase.');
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
    const unsubscribe = subscribeToSplitFeedRealtime(session.user.id, {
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
              '⏳ 2-STEP SETTLEMENT UPDATE',
              'A friend updated a settlement approval request.'
            );
          } else if (evt.isRemote && evt.table === 'expenses') {
            showToast(
              '⚡ LIVE REALTIME SYNC',
              targetExp
                ? `Updated "${targetExp.title}" (${formatRupees(targetExp.totalPaise)}) live!`
                : 'Ledger synced live from a friend.'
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
    return localUser;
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
      if (filterType === 'SOLO' && analysis.kind !== 'solo') return false;
      if (filterType === 'SPLIT' && analysis.kind !== 'split') return false;
      if (filterType === 'SETTLEMENTS' && exp.type !== 'settlement') return false;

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

  const groupedFeed = useMemo(
    () => groupExpensesByDate(filteredExpenses),
    [filteredExpenses]
  );

  const activeDrawerFriend = drawerFriendId ? friendsMap[drawerFriendId] : null;
  const activeDrawerExpenses = useMemo(() => {
    if (!drawerFriendId) return [];
    return [...expenses]
      .filter((exp) => {
        if (exp.type === 'settlement') {
          return exp.paidBy === drawerFriendId || exp.recipientId === drawerFriendId;
        }
        if (exp.paidBy === drawerFriendId) return true;
        return (exp.splits || []).some((s) => s.memberId === drawerFriendId);
      })
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
  }, [drawerFriendId, expenses]);

  // Handlers
  const handleSaveExpense = async (savedExpense) => {
    const existing = expenses.find((e) => e.id === savedExpense.id);
    const isEdit = Boolean(existing);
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
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase3');
          setSqlSetupOpen(true);
        } else {
          showToast('⚠️ CLOUD SAVE FAILED', err.message || 'Could not save expense.');
        }
        setCloudSyncing(false);
        return;
      } finally {
        setCloudSyncing(false);
      }
    } else {
      // Local Mode: append immutable activity audit log + Notification Center entry
      const nowTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      const prevAuditLogs = existing?.auditLogs || [];
      let nextAuditLogs = prevAuditLogs;

      if (savedExpense.type !== 'solo') {
        const auditEntry = isEdit
          ? {
              id: `aud-${Date.now()}`,
              action: 'edited',
              actorName: user.name,
              summaryText: `Edited by ${user.name} from ${formatRupees(
                existing.totalPaise
              )} to ${formatRupees(savedExpense.totalPaise)} at ${nowTime}`,
              oldTotalPaise: existing.totalPaise,
              newTotalPaise: savedExpense.totalPaise,
              createdAt: Date.now(),
            }
          : {
              id: `aud-${Date.now()}`,
              action: 'created',
              actorName: user.name,
              summaryText: `Created by ${user.name} (${formatRupees(
                savedExpense.totalPaise
              )}) at ${savedExpense.time || nowTime}`,
              newTotalPaise: savedExpense.totalPaise,
              createdAt: Date.now(),
            };
        nextAuditLogs = [...prevAuditLogs, auditEntry];

        setLocalNotifications((prev) => [
          {
            id: `notif-${Date.now()}`,
            actorName: user.name,
            expenseId: savedExpense.id,
            action: isEdit ? 'edited' : 'created',
            title: isEdit ? '✏️ Split Edited' : '⚡ New Split Added',
            message: auditEntry.summaryText + ` — "${savedExpense.title}"`,
            amountPaise: savedExpense.totalPaise,
            isRead: false,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
      }

      const enrichedExpense = { ...savedExpense, auditLogs: nextAuditLogs };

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
      showToast(
        '⚡ SOLO EXPENSE LOGGED',
        `${savedExpense.title} (${formatRupees(savedExpense.totalPaise)}) added to My True Spend.`
      );
    } else {
      const firstSplit = taggedFriends[0];
      const friendName = friendsMap[firstSplit.memberId]?.name || 'Friend';
      const moreCount = taggedFriends.length > 1 ? ` +${taggedFriends.length - 1} more` : '';
      const actionVerb = isEdit ? 'updated' : 'logged';
      const detail =
        savedExpense.paidBy === 'you'
          ? `${user.name} ${actionVerb} "${savedExpense.title}" — ${friendName} owes ${formatRupees(firstSplit.amountPaise)}${moreCount}`
          : `${friendsMap[savedExpense.paidBy]?.name || 'Friend'} paid "${savedExpense.title}" — Your share ${formatRupees(
              savedExpense.splits.find((s) => s.memberId === 'you')?.amountPaise ?? 0
            )}`;
      showToast(`📲 ${friendName.toUpperCase()}'S PHONE`, detail);
      dispatchBrowserNotification(`SplitFeed • ${friendName}`, detail);
    }
  };

  const handleDeleteExpense = async (expenseId) => {
    const target = expenses.find((e) => e.id === expenseId);

    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await deleteCloudExpense(expenseId);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
      } catch (err) {
        showToast('⚠️ DELETE FAILED', err.message || 'Could not remove entry.');
        setCloudSyncing(false);
        return;
      } finally {
        setCloudSyncing(false);
      }
    } else {
      setLocalExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      if (target && target.type !== 'solo') {
        setLocalNotifications((prev) => [
          {
            id: `notif-${Date.now()}`,
            actorName: user.name,
            expenseId,
            action: 'deleted',
            title: '🗑️ Split Deleted',
            message: `${user.name} deleted "${target.title}" (${formatRupees(
              target.totalPaise
            )}).`,
            amountPaise: target.totalPaise,
            isRead: false,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
      }
    }

    if (target) {
      showToast('🗑️ ENTRY REMOVED', `Deleted "${target.title}" from ledger.`);
    }
  };

  const handleSettleUp = (friend, netPaise) => {
    if (netPaise === 0) return;
    setDrawerFriendId(null);
    setSettleTarget({ friend, netPaise });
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

  // Step 1 of Two-Step Mutual Approval Settlement (does NOT modify balance until Step 2 approves)
  const handleConfirmSettle = async ({
    friend,
    netPaise,
    settlePaise,
    method,
    txRef = '',
    upiRef = '',
  }) => {
    const check = canInitiateTwoStepSettlement({
      friend,
      netPaise,
      settlePaise,
      method,
      isCloudActive,
    });
    if (!check.allowed) {
      showToast('🔒 CANNOT INITIATE SETTLEMENT', check.reason);
      return;
    }

    const methodLabel = method === 'upi' ? 'UPI' : 'Cash';
    const payerIsYou = netPaise < 0;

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
          note: `${methodLabel} 2-step settlement request`,
        });
        const reqResult = await fetchCloudSettlementRequests(session.user.id, friends);
        setCloudSettlementRequests(reqResult.requests);
        setNeedsPhase5Migration(Boolean(reqResult.needsPhase5Migration));
        setSettleTarget(null);
        triggerPulse(null, [friend.id]);
        showToast(
          `⏳ STEP 1 SENT TO ${friend.name.toUpperCase()}`,
          `Requested ${formatRupees(settlePaise)} (${methodLabel}). Balance settles once ${friend.name} approves Step 2.`
        );
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase5');
          setSqlSetupOpen(true);
        } else {
          showToast('⚠️ REQUEST FAILED', err.message || 'Could not initiate 2-step settlement.');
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
      status: SETTLEMENT_REQ_STATUS.PENDING_COUNTERPARTY,
      createdAt: Date.now(),
    };

    setLocalSettlementRequests((prev) => [reqEntry, ...prev]);
    setLocalNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        actorName: user.name,
        expenseId: null,
        action: 'settled',
        title: '⏳ Step 1 Settlement Requested',
        message: `Sent ${formatRupees(settlePaise)} (${methodLabel}) request to ${friend.name}. Awaiting Step 2 approval.`,
        amountPaise: settlePaise,
        isRead: false,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
    setSettleTarget(null);
    triggerPulse(null, [friend.id]);
    showToast(
      `⏳ STEP 1 SUBMITTED`,
      `Awaiting ${friend.name}'s Step 2 approval for ${formatRupees(settlePaise)}.`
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
          showToast(
            '✅ 2-STEP SETTLEMENT APPROVED',
            `Both parties approved ${formatRupees(req.amountPaise)} with ${friend.name}. Balance updated!`
          );
        } else if (decision === 'reject') {
          showToast('❌ REQUEST DECLINED', `Declined ${friend.name}'s settlement request.`);
        } else {
          showToast('🚫 REQUEST CANCELLED', `Cancelled settlement request with ${friend.name}.`);
        }
      } catch (err) {
        showToast('⚠️ ACTION FAILED', err.message || 'Could not update settlement request.');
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
      showToast('🔒 DUAL APPROVAL REQUIRED', 'Only the other party can approve Step 2.');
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
        effectiveDecision === 'cancel' ? '🚫 REQUEST CANCELLED' : '❌ REQUEST DECLINED',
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
    setLocalExpenses((prev) => [settlement, ...prev]);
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
        '🔒 VERIFIED USERS ONLY',
        'Shadow profiles are disabled. Only registered SplitFeed users can be added.'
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
          '✨ FRIEND LINKED',
          `${created.name} linked two-way in real time!`
        );
      } catch (err) {
        if (isSchemaMissingError(err)) {
          setSqlInitialTab('phase2');
          setSqlSetupOpen(true);
        } else {
          showToast('⚠️ ADD FRIEND FAILED', err.message || 'Could not add friend.');
        }
      } finally {
        setCloudSyncing(false);
      }
    }
  };

  const handleRemoveFriend = async (friend) => {
    if (!friend?.id) return;
    if (isCloudActive && session?.user?.id) {
      try {
        setCloudSyncing(true);
        await removeCloudFriend(friend.id);
        const ledger = await fetchCloudLedger(session.user.id);
        setCloudFriends(ledger.friends);
        setCloudExpenses(ledger.expenses);
        setDrawerFriendId((prev) => (prev === friend.id ? null : prev));
        setSettleTarget((prev) => (prev?.friend?.id === friend.id ? null : prev));
        showToast('👋 FRIEND REMOVED', `Removed ${friend.name} from your friends list.`);
      } catch (err) {
        showToast('⚠️ REMOVE FAILED', err.message || 'Could not remove friend.');
      } finally {
        setCloudSyncing(false);
      }
    } else {
      setLocalFriends((prev) => prev.filter((f) => f.id !== friend.id));
      setDrawerFriendId((prev) => (prev === friend.id ? null : prev));
      setSettleTarget((prev) => (prev?.friend?.id === friend.id ? null : prev));
      showToast('👋 FRIEND REMOVED', `Removed ${friend.name} from your friends list.`);
    }
  };

  const handleResetDemo = () => {
    setLocalFriends(createDemoFriends());
    setLocalExpenses(createDemoExpenses());
    setLocalNotifications(createDemoNotifications());
    setLocalSettlementRequests([]);
    setFilterType('ALL');
    setSearchQuery('');
    setDrawerFriendId(null);
    showToast('🔄 DEMO DATA RESET', 'Restored fresh local demo ledger & audit logs.');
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
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
    if (result === 'granted') {
      dispatchBrowserNotification(
        'SplitFeed Alerts Active',
        'You will receive live alerts whenever a friend adds, edits, or deletes a split.'
      );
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
      if (claimedCount > 0) {
        showToast(
          '🔗 SHADOW PROFILES CLAIMED',
          `Found & linked ${claimedCount} shared friend ledger${claimedCount > 1 ? 's' : ''}!`
        );
      } else {
        showToast('⚡ WELCOME TO SPLITFEED', `Signed in as ${profile.display_name}`);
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

  // Gate 1: Auth loading splash in Cloud Mode
  if (dataMode === 'cloud' && isSupabaseConfigured && authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090A0F] bg-dot-matrix">
        <div className="text-center">
          <h1 className="font-syne text-2xl font-extrabold text-white">
            <span className="text-[#FF3366]">Split</span>Feed
          </h1>
          <p className="mt-2 font-mono-num text-xs text-[#00F0FF]">
            CONNECTING TO SUPABASE...
          </p>
        </div>
      </div>
    );
  }

  // Gate 2: Auth Screen when Cloud Mode is active and not logged in
  if (dataMode === 'cloud' && isSupabaseConfigured && !session) {
    return (
      <AuthScreen
        onUseLocalMode={() => {
          setDataMode('local');
          showToast('💾 LOCAL MODE ACTIVE', 'Using offline demo ledger in browser storage.');
        }}
      />
    );
  }

  // Gate 3: Onboarding Screen if signed in & schema exists & profile missing or not onboarded yet
  if (
    isCloudActive &&
    !sqlSetupOpen &&
    !cloudSyncing &&
    (!cloudProfile || !cloudProfile.onboarded)
  ) {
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
    <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F5F5F7]">
      <NotificationToast toast={toast} onDismiss={() => setToast(null)} />

      <div className="mx-auto flex min-h-[100dvh] max-w-6xl justify-center gap-5 px-0 sm:px-4 sm:py-4 lg:gap-6 lg:px-6 lg:py-6">
        {/* Desktop Left Navigation Rail (lg+) */}
        <aside className="hidden lg:flex lg:w-56 xl:w-60 lg:shrink-0 lg:flex-col lg:justify-between lg:sticky lg:top-6 lg:h-[calc(100dvh-3rem)]">
          <div className="space-y-5">
            <div className="flex items-center justify-between px-2">
              <h1 className="font-display text-[24px] font-bold tracking-tight leading-none">
                <span className="border-b-2 border-[#EF4444] pb-[1px] text-[#EF4444]">Split</span>
                <span className="border-b-2 border-white pb-[1px] text-white">Feed</span>
              </h1>
              {isSupabaseConfigured && (
                <button
                  type="button"
                  onClick={() => setDataMode((prev) => (prev === 'cloud' ? 'local' : 'cloud'))}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                  title={isCloudActive ? 'Cloud mode (tap for Local)' : 'Local mode (tap for Cloud)'}
                >
                  {isCloudActive ? (
                    realtimeConnected ? (
                      <Radio className="h-4 w-4 text-[#A3E635]" />
                    ) : (
                      <Cloud className="h-4 w-4 text-zinc-300" />
                    )
                  ) : (
                    <HardDrive className="h-4 w-4 text-zinc-400" />
                  )}
                </button>
              )}
            </div>

            <nav className="space-y-1.5" aria-label="Desktop Navigation">
              <button
                type="button"
                onClick={() => setActiveTab('feed')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === 'feed'
                    ? 'bg-[#18191D] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Home className="h-4 w-4" />
                <span>Feed</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('friends')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === 'friends'
                    ? 'bg-[#18191D] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Users className="h-4 w-4" />
                <span>Friends</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('insights')}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === 'insights'
                    ? 'bg-[#18191D] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <BarChart3 className="h-4 w-4" />
                <span>Insights</span>
              </button>

              <button
                type="button"
                onClick={() => setNotifModalOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-sm font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                <span className="flex items-center gap-3">
                  <Bell className="h-4 w-4" />
                  <span>Alerts</span>
                </span>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-[#EF4444] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => openNewExpense(null)}
              className="brutal-btn flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-bold text-[#0A0A0C] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              <span>Log Expense</span>
            </button>

            {deferredInstallPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] py-2 text-xs font-semibold text-zinc-200 hover:bg-white/[0.08]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install App</span>
              </button>
            )}
          </div>

          {/* Desktop Profile Card Footer */}
          <div className="ambient-card-neutral flex items-center justify-between gap-2 rounded-2xl p-3">
            <button
              type="button"
              onClick={() => setEditProfileOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              title="Edit Profile"
            >
              <FunkyLogo
                avatarId={user.avatarId}
                avatarUrl={user.avatarUrl}
                accentColor={user.accentColor}
                size={34}
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">{user.name}</p>
                <p className="truncate font-mono-num text-[10px] text-zinc-400">{user.handle}</p>
              </div>
            </button>
            {isCloudActive ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleResetDemo}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                title="Reset Demo"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </aside>

        {/* Main Adaptive Shell (Phone -> Tablet -> Desktop Center Feed) */}
        <div className="relative flex min-h-[100dvh] w-full flex-1 flex-col bg-[#0A0A0C] sm:max-w-xl md:max-w-2xl sm:min-h-[calc(100dvh-2rem)] sm:rounded-[26px] sm:border sm:border-white/[0.06] lg:min-h-[calc(100dvh-3rem)]">
          {/* Mobile & Tablet Header (hidden on lg+ desktop where sidebar takes over) */}
          <header className="safe-top sticky top-0 z-20 flex items-center justify-between bg-[#0A0A0C]/95 px-4 pb-3 backdrop-blur-md sm:rounded-t-[26px] lg:hidden">
            <div className="flex w-16 items-center">
              {isSupabaseConfigured && (
                <button
                  type="button"
                  onClick={() => setDataMode((prev) => (prev === 'cloud' ? 'local' : 'cloud'))}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                  title={isCloudActive ? 'Cloud mode (tap for Local)' : 'Local mode (tap for Cloud)'}
                  aria-label="Toggle Cloud or Local mode"
                >
                  {isCloudActive ? (
                    realtimeConnected ? (
                      <Radio className="h-4 w-4 text-[#A3E635]" />
                    ) : (
                      <Cloud className="h-4 w-4 text-zinc-300" />
                    )
                  ) : (
                    <HardDrive className="h-4 w-4 text-zinc-400" />
                  )}
                </button>
              )}
            </div>

            <h1 className="font-display text-[21px] sm:text-[22px] font-bold tracking-tight leading-none">
              <span className="border-b-2 border-[#EF4444] pb-[1px] text-[#EF4444]">Split</span>
              <span className="border-b-2 border-white pb-[1px] text-white">Feed</span>
            </h1>

            <div className="flex w-16 items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => setNotifModalOpen(true)}
                className="relative rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                title="Alerts"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#EF4444]" />
                )}
              </button>

              {isCloudActive ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleResetDemo}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                  title="Reset Demo"
                  aria-label="Reset Demo"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
          </header>

          {/* Optional Phase 3 / 2-Step SQL Upgrade Bar */}
          {isCloudActive && (needsPhase3Migration || needsPhase5Migration) && (
            <div className="flex items-center justify-between border-b border-white/[0.06] bg-white/[0.03] px-4 py-1.5 text-[11px] text-zinc-300">
              <span>
                {needsPhase5Migration
                  ? 'Run 2-Step Settle SQL in Supabase to enable mutual settlement approvals'
                  : 'Run Phase 3 SQL'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSqlInitialTab(needsPhase5Migration ? 'phase5' : 'phase3');
                  setSqlSetupOpen(true);
                }}
                className="font-mono-num text-[10px] font-bold text-white underline"
              >
                SQL
              </button>
            </div>
          )}

          {/* Pinned Stories Bar */}
          <StoriesBar
            user={user}
            friends={friends}
            ledgerSummary={ledgerSummary}
            activeFriendId={drawerFriendId}
            pulsingFriendIds={pulsingFriendIds}
            onSelectFriend={(fid) => setDrawerFriendId(fid)}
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
                {/* Minimal Ambient Bento Strip */}
                <section
                  aria-label="Balances"
                  className="grid grid-cols-3 gap-2 px-3 pt-3 sm:gap-3 sm:px-4"
                >
                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-neutral brutal-card-hover min-w-0 rounded-2xl p-3 text-left sm:p-3.5"
                    title="View category insights"
                  >
                    <span className="block text-[10.5px] font-medium text-zinc-400">
                      Your Spend
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[14px] font-bold text-white sm:text-[16px]">
                      {formatRupees(ledgerSummary.myTrueSpendPaise)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-lime brutal-card-hover min-w-0 rounded-2xl p-3 text-left sm:p-3.5"
                    title="View who owes you"
                  >
                    <span className="block text-[10.5px] font-medium text-zinc-400">
                      Owed to You
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[14px] font-bold text-[#A3E635] sm:text-[16px]">
                      +{formatRupees(ledgerSummary.totalToReceivePaise)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('insights')}
                    className="ambient-card-red brutal-card-hover min-w-0 rounded-2xl p-3 text-left sm:p-3.5"
                    title="View who you owe"
                  >
                    <span className="block text-[10.5px] font-medium text-zinc-400">
                      You Owe
                    </span>
                    <p className="mt-1 truncate font-mono-num text-[14px] font-bold text-[#EF4444] sm:text-[16px]">
                      -{formatRupees(ledgerSummary.totalToPayPaise)}
                    </p>
                  </button>
                </section>

                {/* Pending 2-Step Settlement Approvals Banner */}
                {pendingSettlementRequests.length > 0 && (
                  <section
                    aria-label="Pending Settlement Approvals"
                    className="space-y-2 px-3 pt-3 sm:px-4"
                  >
                    {pendingSettlementRequests.map((req) => {
                      const f = friendsMap[req.friendId] || {
                        id: req.friendId,
                        name: 'Friend',
                      };
                      const youApprove = canApproveSettlementRequest(req, 'you');
                      const methodLabel = req.method === 'upi' ? 'UPI' : 'Cash';
                      const payerLabel = req.payerActor === 'you' ? 'You' : f.name;
                      const receiverLabel = req.recipientActor === 'you' ? 'You' : f.name;

                      return (
                        <div
                          key={req.id}
                          className="rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/[0.07] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase text-[#FACC15]">
                              <Clock className="h-3.5 w-3.5" />
                              <span>
                                {youApprove
                                  ? `Step 2 Approval Needed • ${f.name}`
                                  : `Step 1 Sent • Waiting for ${f.name}`}
                              </span>
                            </span>
                            <span className="font-mono-num text-xs font-bold text-white">
                              {formatRupees(req.amountPaise)}
                            </span>
                          </div>

                          <p className="mt-1 text-[11px] text-zinc-300">
                            {payerLabel} → {receiverLabel} ({methodLabel})
                            {req.utr ? ` • UTR ${req.utr}` : ''}
                          </p>

                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {youApprove ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRespondSettlementRequest(req.id, 'approve')
                                  }
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#A3E635] px-3 py-1.5 font-mono-num text-[11px] font-bold text-[#0A0A0C] hover:opacity-90"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Approve &amp; Settle</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRespondSettlementRequest(req.id, 'reject')
                                  }
                                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-1.5 font-mono-num text-[11px] font-bold text-[#EF4444] hover:bg-[#EF4444]/20"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>Decline</span>
                                </button>
                              </>
                            ) : (
                              <>
                                {!isCloudActive && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRespondSettlementRequest(
                                        req.id,
                                        'simulate_approve'
                                      )
                                    }
                                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#A3E635] px-3 py-1.5 font-mono-num text-[10.5px] font-bold text-[#0A0A0C] hover:opacity-90"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>Simulate {f.name} Approval (Demo)</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRespondSettlementRequest(req.id, 'cancel')
                                  }
                                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 font-mono-num text-[10.5px] font-semibold text-zinc-200 hover:bg-white/[0.12]"
                                >
                                  <span>Cancel</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}

                {/* Responsive Filter Pills + Search (stacks cleanly on narrow phones, single row on sm+) */}
                <section className="flex flex-col gap-2 px-3 pt-2.5 sm:flex-row sm:items-center sm:px-4">
                  <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                    {[
                      { id: 'ALL', label: 'All' },
                      { id: 'SOLO', label: 'Solo' },
                      { id: 'SPLIT', label: 'Split' },
                      { id: 'SETTLEMENTS', label: 'Settled' },
                    ].map((pill) => {
                      const active = filterType === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setFilterType(pill.id)}
                          className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'bg-white text-[#0A0A0C]'
                              : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search..."
                      className="w-full rounded-full border border-white/[0.06] bg-[#141518] py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                        aria-label="Clear search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </section>

                {/* Date-Wise Feed */}
                <section aria-label="Expense Feed" className="mt-3 space-y-4 px-3 sm:px-4">
                  {groupedFeed.length === 0 ? (
                    <div className="brutal-card rounded-2xl p-8 text-center">
                      <p className="text-sm font-semibold text-zinc-200">
                        No expenses yet
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Log a solo spend or split a bill with friends to see it here.
                      </p>
                      <button
                        type="button"
                        onClick={() => openNewExpense(null)}
                        className="brutal-btn mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0A0A0C] hover:opacity-90"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                        <span>Add Expense</span>
                      </button>
                    </div>
                  ) : (
                    groupedFeed.map((group) => (
                      <div key={group.date} className="space-y-2">
                        <div className="sticky top-[52px] z-10 flex items-center justify-between bg-[#0A0A0C]/95 px-1 py-1.5 backdrop-blur lg:top-0">
                          <span className="font-display text-xs font-semibold text-zinc-300">
                            {formatDateShort(group.date)}
                          </span>
                          <span className="font-mono-num text-[11px] text-zinc-500">
                            Spend {formatRupees(group.dayTrueSpendPaise)}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {group.items.map((expense) => (
                            <FeedCard
                              key={expense.id}
                              expense={expense}
                              friendsMap={friendsMap}
                              isPulsing={pulsingExpenseIds.includes(expense.id)}
                              onEdit={openEditExpense}
                              onDelete={handleDeleteExpense}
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
              /* Friends Directory Tab — 1-col on mobile, 2-col grid on tablet+ */
              <section className="space-y-3 p-3 sm:p-4">
                <div className="flex items-center justify-between px-1">
                  <h2 className="font-display text-sm font-semibold text-zinc-200">
                    Friends ({friends.length})
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditProfileOpen(true)}
                      className="rounded-full border border-white/[0.08] px-3 py-1 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                    >
                      My Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddFriendOpen(true)}
                      className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#0A0A0C] hover:opacity-90"
                    >
                      + Add Friend
                    </button>
                  </div>
                </div>

                {friends.length === 0 ? (
                  <div className="brutal-card rounded-2xl p-6 text-center text-xs text-zinc-500">
                    No friends yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {friends.map((friend) => {
                      const s = ledgerSummary.byFriend[friend.id] || { netPaise: 0 };
                      return (
                        <div
                          key={friend.id}
                          className="brutal-card brutal-card-hover flex w-full items-center justify-between gap-2 rounded-2xl p-3"
                        >
                          <button
                            type="button"
                            onClick={() => setDrawerFriendId(friend.id)}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`shrink-0 rounded-full p-[2px] ${
                                  s.netPaise > 0
                                    ? 'border-2 border-[#A3E635]/80'
                                    : s.netPaise < 0
                                      ? 'border-2 border-[#EF4444]/85'
                                      : 'border border-dashed border-zinc-700'
                                }`}
                              >
                                <FunkyLogo
                                  avatarId={friend.avatarId}
                                  avatarUrl={friend.avatarUrl}
                                  accentColor="#E4E4E7"
                                  size={38}
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-white">{friend.name}</p>
                                <p className="truncate font-mono-num text-[10px] text-zinc-500">
                                  {friend.handle}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <span
                                  className={`block font-mono-num text-xs font-bold ${
                                    s.netPaise > 0
                                      ? 'text-[#A3E635]'
                                      : s.netPaise < 0
                                        ? 'text-[#EF4444]'
                                        : 'text-zinc-400'
                                  }`}
                                >
                                  {s.netPaise === 0
                                    ? '₹0'
                                    : formatRupees(s.netPaise, { signed: true })}
                                </span>
                                <span className="block font-mono-num text-[9.5px] text-zinc-500">
                                  {s.netPaise > 0
                                    ? 'Owes you'
                                    : s.netPaise < 0
                                      ? 'You owe'
                                      : 'Settled'}
                                </span>
                              </div>
                              <ArrowRight className="h-3.5 w-3.5 text-zinc-600" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDrawerFriendId(friend.id)}
                            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-[#EF4444]/10 hover:text-[#EF4444]"
                            aria-label={`Remove ${friend.name}`}
                            title={`Open ${friend.name} to remove`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </main>

          {/* Bottom Docked Navigation (Phones & Tablets < lg; hidden on Desktop) */}
          <nav
            aria-label="Primary Navigation"
            className="safe-bottom fixed bottom-0 left-0 right-0 z-30 mx-auto flex w-full items-center justify-around border-t border-white/[0.06] bg-[#0A0A0C]/95 px-4 pt-2 backdrop-blur-md sm:sticky sm:max-w-xl md:max-w-2xl sm:rounded-b-[26px] lg:hidden"
          >
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl px-3.5 py-1.5 transition-colors ${
                activeTab === 'feed'
                  ? 'bg-[#1D1E22] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label="Feed"
            >
              <Home className="h-4.5 w-4.5" />
              <span className="text-[10px] font-medium leading-none">Feed</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('insights')}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl px-3.5 py-1.5 transition-colors ${
                activeTab === 'insights'
                  ? 'bg-[#1D1E22] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label="Insights"
            >
              <BarChart3 className="h-4.5 w-4.5" />
              <span className="text-[10px] font-medium leading-none">Insights</span>
            </button>

            <button
              type="button"
              onClick={() => openNewExpense(null)}
              className="brutal-btn flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0A0A0C] shadow-lg transition-transform"
              aria-label="Log Expense"
              title="Log Expense"
            >
              <Plus className="h-5 w-5" strokeWidth={2.5} />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('friends')}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl px-3.5 py-1.5 transition-colors ${
                activeTab === 'friends'
                  ? 'bg-[#1D1E22] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label="Friends"
            >
              <Users className="h-4.5 w-4.5" />
              <span className="text-[10px] font-medium leading-none">Friends</span>
            </button>
          </nav>
        </div>

        {/* Desktop Companion Side Panel */}
        <DiagnosticsPanel
          friends={friends}
          expenses={expenses}
          ledgerSummary={ledgerSummary}
          onSelectFriend={(fid) => setDrawerFriendId(fid)}
          dataMode={isCloudActive ? 'cloud' : 'local'}
          realtimeConnected={realtimeConnected}
        />
      </div>

      {/* Modals & Drawers */}
      <ExpenseModal
        isOpen={expenseModalOpen}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
        onSave={handleSaveExpense}
        user={user}
        friends={friends}
        existingExpenses={expenses}
        editingExpense={editingExpense}
        defaultFriendId={defaultModalFriendId}
      />

      <FriendDrawer
        friend={activeDrawerFriend}
        stats={activeDrawerFriend ? ledgerSummary.byFriend[activeDrawerFriend.id] : null}
        sharedExpenses={activeDrawerExpenses}
        pendingRequests={pendingSettlementRequests}
        isCloudActive={isCloudActive}
        user={user}
        friendsMap={friendsMap}
        onClose={() => setDrawerFriendId(null)}
        onSettleUp={handleSettleUp}
        onRespondSettlementRequest={handleRespondSettlementRequest}
        onRemoveFriend={handleRemoveFriend}
        onLogWithFriend={(fid) => {
          setDrawerFriendId(null);
          openNewExpense(fid);
        }}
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
            initialAccentColor={user.accentColor}
            isEditing
            isCloudActive={isCloudActive}
            onClose={() => setEditProfileOpen(false)}
            onComplete={async (fields) => {
              if (isCloudActive) {
                await handleCompleteOnboarding(fields);
              } else {
                setLocalUser((prev) => ({
                  ...prev,
                  name: fields.displayName,
                  handle: fields.handle,
                  upiId: fields.upiId || '',
                  avatarId: fields.avatarId,
                  avatarUrl: fields.avatarUrl || null,
                  accentColor: fields.accentColor,
                }));
                showToast('⚡ PROFILE UPDATED', `Updated profile for ${fields.displayName}`);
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
        onEnableBrowserAlerts={handleEnableBrowserAlerts}
      />

      <SettleUpModal
        isOpen={Boolean(settleTarget)}
        friend={settleTarget?.friend || null}
        user={user}
        netPaise={settleTarget?.netPaise || 0}
        isCloudActive={isCloudActive}
        onClose={() => setSettleTarget(null)}
        onConfirmSettle={handleConfirmSettle}
        onSaveUpi={handleSaveUpi}
      />

      <SqlSetupModal
        isOpen={sqlSetupOpen}
        initialTab={sqlInitialTab}
        onClose={() => setSqlSetupOpen(false)}
        onRetrySync={() => syncCloudState(session)}
        onSwitchLocal={() => {
          setSqlSetupOpen(false);
          setDataMode('local');
        }}
      />
    </div>
  );
}
