import React, { useState, useMemo, useEffect } from 'react';
import { X, AlertTriangle, Check, Users, User } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { CATEGORIES, getLocalTodayISO } from '../data/constants.js';
import {
  rupeesToPaise,
  paiseToInputString,
  formatRupees,
  splitEquallyPaise,
  splitByPercentagePaise,
  validateExactSplits,
  findPotentialDuplicate,
} from '../engine/ledger.js';
import { validateNotFutureDateISO } from '../engine/immutableLedger.js';

export function ExpenseModal({
  isOpen,
  onClose,
  onSave,
  user,
  friends,
  existingExpenses,
  editingExpense = null,
  defaultFriendId = null,
}) {
  const [amountInput, setAmountInput] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('FOOD');
  const [date, setDate] = useState(getLocalTodayISO());
  const [paidBy, setPaidBy] = useState('you');
  const [taggedFriendIds, setTaggedFriendIds] = useState([]);
  const [includeYou, setIncludeYou] = useState(true);
  const [splitMode, setSplitMode] = useState('equal'); // 'equal' | 'exact' | 'percent'
  const [exactInputs, setExactInputs] = useState({});
  const [percentInputs, setPercentInputs] = useState({});
  const [duplicateDismissed, setDuplicateDismissed] = useState(false);

  // Initialize state whenever modal opens or editingExpense changes
  useEffect(() => {
    if (!isOpen) return;
    setDuplicateDismissed(false);

    if (editingExpense) {
      setAmountInput(paiseToInputString(editingExpense.totalPaise));
      setTitle(editingExpense.title || '');
      setCategory(editingExpense.category || 'FOOD');
      setDate(editingExpense.date || getLocalTodayISO());
      setPaidBy(editingExpense.paidBy || 'you');
      setSplitMode(editingExpense.splitMode || 'equal');

      const splitMembers = (editingExpense.splits || []).map((s) => s.memberId);
      setIncludeYou(splitMembers.includes('you'));
      setTaggedFriendIds(splitMembers.filter((id) => id !== 'you'));

      const nextExact = {};
      const nextPct = {};
      for (const s of editingExpense.splits || []) {
        nextExact[s.memberId] = paiseToInputString(s.amountPaise);
        if (editingExpense.totalPaise > 0) {
          nextPct[s.memberId] = String(
            Number(((s.amountPaise / editingExpense.totalPaise) * 100).toFixed(2))
          );
        }
      }
      setExactInputs(nextExact);
      setPercentInputs(nextPct);
    } else {
      setAmountInput('');
      setTitle('');
      setCategory('FOOD');
      setDate(getLocalTodayISO());
      setPaidBy('you');
      setIncludeYou(true);
      setTaggedFriendIds(defaultFriendId ? [defaultFriendId] : []);
      setSplitMode('equal');
      setExactInputs({});
      setPercentInputs({});
    }
  }, [isOpen, editingExpense, defaultFriendId]);

  const totalPaise = useMemo(() => rupeesToPaise(amountInput), [amountInput]);

  // Active participants in the split
  const participantIds = useMemo(() => {
    const ids = [];
    if (includeYou) ids.push('you');
    for (const fid of taggedFriendIds) {
      if (!ids.includes(fid)) ids.push(fid);
    }
    return ids;
  }, [includeYou, taggedFriendIds]);

  const isSolo = taggedFriendIds.length === 0 && paidBy === 'you' && includeYou;

  // Auto-seed percentages evenly when switching to percent mode if empty
  const handleModeChange = (mode) => {
    setSplitMode(mode);
    if (mode === 'percent' && participantIds.length > 0) {
      const n = participantIds.length;
      const base = Math.floor((10000 / n)) / 100;
      const seeded = {};
      let running = 0;
      participantIds.forEach((id, idx) => {
        if (idx === n - 1) {
          seeded[id] = String(Number((100 - running).toFixed(2)));
        } else {
          seeded[id] = String(base);
          running += base;
        }
      });
      setPercentInputs((prev) => {
        const hasAll = participantIds.every((id) => prev[id] !== undefined && prev[id] !== '');
        return hasAll ? prev : seeded;
      });
    } else if (mode === 'exact' && participantIds.length > 0 && totalPaise > 0) {
      const hasAll = participantIds.every((id) => exactInputs[id] !== undefined && exactInputs[id] !== '');
      if (!hasAll) {
        const eq = splitEquallyPaise(totalPaise, participantIds);
        const seeded = {};
        for (const s of eq) seeded[s.memberId] = paiseToInputString(s.amountPaise);
        setExactInputs(seeded);
      }
    }
  };

  const toggleFriend = (friendId) => {
    setTaggedFriendIds((prev) => {
      const exists = prev.includes(friendId);
      if (exists) {
        // Prevent untagging the friend who paid
        if (paidBy === friendId) return prev;
        return prev.filter((id) => id !== friendId);
      }
      return [...prev, friendId];
    });
  };

  const handlePayerChange = (newPayerId) => {
    setPaidBy(newPayerId);
    if (newPayerId !== 'you') {
      // Ensure the paying friend is tagged and 'you' is included so the split makes sense
      setTaggedFriendIds((prev) => (prev.includes(newPayerId) ? prev : [...prev, newPayerId]));
      setIncludeYou(true);
    }
  };

  // Compute live split preview & validation
  const splitEvaluation = useMemo(() => {
    if (totalPaise <= 0 || participantIds.length === 0) {
      return { splits: [], isValid: false, message: 'Enter an amount & select at least 1 person' };
    }

    if (isSolo) {
      return {
        splits: [{ memberId: 'you', amountPaise: totalPaise }],
        isValid: true,
        message: 'Solo personal expense',
      };
    }

    if (splitMode === 'equal') {
      return {
        splits: splitEquallyPaise(totalPaise, participantIds),
        isValid: true,
        message: 'Remainder-safe equal split',
      };
    }

    if (splitMode === 'exact') {
      const exactPaiseMap = {};
      for (const id of participantIds) {
        exactPaiseMap[id] = rupeesToPaise(exactInputs[id] || '0');
      }
      const res = validateExactSplits(totalPaise, participantIds, exactPaiseMap);
      return {
        splits: res.splits,
        isValid: res.isValid,
        remainingPaise: res.remainingPaise,
        message: res.isValid
          ? 'Exact amounts balanced (₹0 left)'
          : res.remainingPaise > 0
            ? `${formatRupees(res.remainingPaise)} remaining to assign`
            : `Over-assigned by ${formatRupees(Math.abs(res.remainingPaise))}`,
      };
    }

    // Percentage mode
    const res = splitByPercentagePaise(totalPaise, participantIds, percentInputs);
    const diffPct = Number(((10000 - res.totalBps) / 100).toFixed(2));
    return {
      splits: res.splits,
      isValid: res.isValid,
      totalPct: Number((res.totalBps / 100).toFixed(2)),
      message: res.isValid
        ? '100% allocated'
        : diffPct > 0
          ? `${diffPct}% remaining`
          : `Over by ${Math.abs(diffPct)}%`,
    };
  }, [totalPaise, participantIds, isSolo, splitMode, exactInputs, percentInputs]);

  // Fuzzy duplicate check
  const potentialDuplicate = useMemo(() => {
    if (editingExpense || duplicateDismissed) return null;
    return findPotentialDuplicate(
      {
        date,
        totalPaise,
        category,
        friendIds: taggedFriendIds,
      },
      existingExpenses,
      editingExpense?.id
    );
  }, [date, totalPaise, category, taggedFriendIds, existingExpenses, editingExpense, duplicateDismissed]);

  if (!isOpen) return null;

  const todayISO = getLocalTodayISO();
  const dateCheck = validateNotFutureDateISO(date, todayISO);
  const canSubmit =
    title.trim().length > 0 &&
    totalPaise > 0 &&
    splitEvaluation.isValid &&
    dateCheck.valid;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit) return;

    const now = new Date();
    const formattedTime = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    onSave({
      id: editingExpense ? editingExpense.id : `exp-${Date.now()}`,
      title: title.trim(),
      category,
      type: isSolo ? 'solo' : 'split',
      date,
      time: editingExpense ? editingExpense.time : formattedTime,
      createdAt: editingExpense ? editingExpense.createdAt : Date.now(),
      paidBy,
      totalPaise,
      splitMode: isSolo ? 'equal' : splitMode,
      splits: splitEvaluation.splits,
    });
  };

  const getMemberInfo = (id) => {
    if (id === 'you') return { id: 'you', name: 'You', avatarId: user.avatarId, avatarUrl: user.avatarUrl, accentColor: user.accentColor };
    return friends.find((f) => f.id === id) || { id, name: 'Friend', avatarId: 'orb', accentColor: '#64748B' };
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[#232736] bg-[#0E1017] shadow-[0_-4px_30px_rgba(0,0,0,0.6)] sm:rounded-2xl">
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#232736] bg-[#0E1017]/95 px-4 py-3 backdrop-blur">
          <div>
            <span className="font-mono-num text-[10px] font-bold uppercase tracking-widest text-[#00F0FF]">
              {editingExpense ? 'EDIT LEDGER ENTRY' : 'NEW LEDGER ENTRY'}
            </span>
            <h2 className="font-display text-lg font-bold text-white">
              {editingExpense ? 'Update Expense' : '+ Log Expense'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#232736] bg-[#141722] p-1.5 text-slate-400 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          {/* Fast Numeric Entry */}
          <div className="rounded-xl border border-[#232736] bg-[#12141D] p-3.5">
            <label className="block font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
              TOTAL BILL AMOUNT (₹)
            </label>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-pixel text-2xl text-[#CCFF00]">₹</span>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                autoFocus
                className="w-full bg-transparent font-pixel text-3xl text-white placeholder:text-slate-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Fuzzy Duplicate Detector Banner */}
          {potentialDuplicate && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#FACC15]/50 bg-[#FACC15]/10 p-3 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FACC15]" />
              <div className="flex-1">
                <p className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-[#FACC15]">
                  FUZZY DUPLICATE DETECTED
                </p>
                <p className="mt-0.5 text-slate-200">
                  "{potentialDuplicate.title}" for{' '}
                  <span className="font-mono-num font-bold">
                    {formatRupees(potentialDuplicate.totalPaise)}
                  </span>{' '}
                  was already logged on {potentialDuplicate.date}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateDismissed(true)}
                className="rounded border border-[#FACC15]/40 px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#FACC15] hover:bg-[#FACC15]/20"
              >
                IGNORE
              </button>
            </div>
          )}

          {/* Title & Date */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <div className="sm:col-span-3">
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
                WHAT WAS IT FOR?
              </label>
              <input
                type="text"
                placeholder="e.g., Chai, Uber, Dinner..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF] focus:outline-none"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
                DATE
              </label>
              <input
                type="date"
                value={date}
                max={todayISO}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-[#232736] bg-[#12141D] px-2.5 py-2 font-mono-num text-xs text-white focus:border-[#00F0FF] focus:outline-none"
                required
              />
            </div>
          </div>

          {!dateCheck.valid && (
            <p className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#EF4444]">
              {dateCheck.reason}
            </p>
          )}

          {/* Category Sticker Selector */}
          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
              CATEGORY STICKER
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.filter((c) => c.id !== 'SETTLED').map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-mono-num text-[11px] font-bold transition-all active:translate-y-0.5 ${
                      active
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-white shadow-[2px_2px_0px_#00F0FF]'
                        : 'border-[#232736] bg-[#12141D] text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span>{cat.emoji}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Who Paid Switcher */}
          <div>
            <label className="mb-1.5 block font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
              WHO PAID THE BILL?
            </label>
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => handlePayerChange('you')}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-all ${
                  paidBy === 'you'
                    ? 'border-[#CCFF00] bg-[#CCFF00] text-[#090A0F]'
                    : 'border-[#232736] bg-[#12141D] text-slate-300'
                }`}
              >
                <FunkyLogo avatarId={user.avatarId} avatarUrl={user.avatarUrl} accentColor={user.accentColor} size={18} />
                <span>You</span>
              </button>
              {friends.map((f) => {
                const active = paidBy === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handlePayerChange(f.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-all ${
                      active
                        ? 'border-[#FF3366] bg-[#FF3366] text-white'
                        : 'border-[#232736] bg-[#12141D] text-slate-300'
                    }`}
                  >
                    <FunkyLogo avatarId={f.avatarId} avatarUrl={f.avatarUrl} accentColor={f.accentColor} size={18} />
                    <span>{f.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tap-to-Tag Friends */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-slate-400">
                TAG FRIENDS TO SPLIT WITH
              </label>
              <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold text-[#00F0FF]">
                {isSolo ? (
                  <>
                    <User className="h-3 w-3" /> SOLO MODE
                  </>
                ) : (
                  <>
                    <Users className="h-3 w-3" /> {participantIds.length} IN SPLIT
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {/* Toggle whether "You" are part of consumption */}
              <button
                type="button"
                disabled={paidBy !== 'you'}
                onClick={() => setIncludeYou((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                  includeYou
                    ? 'border-[#CCFF00] bg-[#CCFF00]/15 text-[#CCFF00]'
                    : 'border-[#232736] bg-[#12141D] text-slate-500'
                } ${paidBy !== 'you' ? 'opacity-80 cursor-not-allowed' : ''}`}
                title={
                  paidBy !== 'you'
                    ? 'You are included when a friend paid for you'
                    : 'Tap to toggle your personal share (e.g., off if you paid 100% on behalf of friends)'
                }
              >
                <FunkyLogo avatarId={user.avatarId} avatarUrl={user.avatarUrl} accentColor={user.accentColor} size={20} />
                <span>You</span>
                {includeYou && <Check className="h-3 w-3" />}
              </button>

              {friends.map((f) => {
                const tagged = taggedFriendIds.includes(f.id);
                const isPayer = paidBy === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => toggleFriend(f.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all active:translate-y-0.5 ${
                      tagged
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-white shadow-[2px_2px_0px_#00F0FF]'
                        : 'border-[#232736] bg-[#12141D] text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <FunkyLogo avatarId={f.avatarId} avatarUrl={f.avatarUrl} accentColor={f.accentColor} size={20} />
                    <span>{f.name}</span>
                    {isPayer && (
                      <span className="rounded bg-[#FF3366] px-1 text-[9px] font-bold text-white">
                        PAYER
                      </span>
                    )}
                    {tagged && !isPayer && <Check className="h-3 w-3 text-[#00F0FF]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Split Modes (Shown when not Solo) */}
          {!isSolo && participantIds.length > 0 && (
            <div className="rounded-xl border border-[#232736] bg-[#12141D] p-3">
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#090A0F] p-1">
                {[
                  { id: 'equal', label: 'Equal (=)' },
                  { id: 'exact', label: 'Exact (₹)' },
                  { id: 'percent', label: 'Percent (%)' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleModeChange(mode.id)}
                    className={`rounded-md py-1.5 font-mono-num text-[11px] font-bold transition-colors ${
                      splitMode === mode.id
                        ? 'bg-[#8B5CF6] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {/* Per-Participant Split Breakdown / Inputs */}
              <div className="mt-3 space-y-2">
                {participantIds.map((pid) => {
                  const member = getMemberInfo(pid);
                  const computed =
                    splitEvaluation.splits.find((s) => s.memberId === pid)?.amountPaise ?? 0;

                  return (
                    <div
                      key={pid}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#1E2230] bg-[#0B0C12] px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FunkyLogo
                          avatarId={member.avatarId}
                          avatarUrl={member.avatarUrl}
                          accentColor={member.accentColor}
                          size={22}
                        />
                        <span className="truncate text-xs font-semibold text-slate-200">
                          {member.name}
                        </span>
                      </div>

                      {splitMode === 'equal' && (
                        <span className="font-mono-num text-xs font-bold text-[#CCFF00]">
                          {formatRupees(computed)}
                        </span>
                      )}

                      {splitMode === 'exact' && (
                        <div className="flex items-center gap-1">
                          <span className="font-mono-num text-xs text-slate-500">₹</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            inputMode="decimal"
                            placeholder="0"
                            value={exactInputs[pid] ?? ''}
                            onChange={(e) =>
                              setExactInputs((prev) => ({ ...prev, [pid]: e.target.value }))
                            }
                            className="w-24 rounded border border-[#2B3042] bg-[#12141D] px-2 py-1 text-right font-mono-num text-xs font-bold text-white focus:border-[#00F0FF] focus:outline-none"
                          />
                        </div>
                      )}

                      {splitMode === 'percent' && (
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[11px] text-slate-400">
                            {formatRupees(computed)}
                          </span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              inputMode="decimal"
                              placeholder="0"
                              value={percentInputs[pid] ?? ''}
                              onChange={(e) =>
                                setPercentInputs((prev) => ({ ...prev, [pid]: e.target.value }))
                              }
                              className="w-16 rounded border border-[#2B3042] bg-[#12141D] px-2 py-1 text-right font-mono-num text-xs font-bold text-white focus:border-[#00F0FF] focus:outline-none"
                            />
                            <span className="font-mono-num text-xs text-slate-400">%</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Live Split Validation Footer */}
              <div
                className={`mt-2.5 flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono-num text-[11px] font-bold ${
                  splitEvaluation.isValid
                    ? 'bg-[#CCFF00]/10 text-[#CCFF00]'
                    : 'bg-[#FF3366]/15 text-[#FF3366]'
                }`}
              >
                <span>{splitEvaluation.message}</span>
                <span>{formatRupees(totalPaise)}</span>
              </div>
            </div>
          )}

          {/* Submit CTA */}
          <button
            type="submit"
            disabled={!canSubmit}
            className={`brutal-btn w-full rounded-xl border py-3 font-display text-sm font-bold uppercase tracking-wider transition-all ${
              canSubmit
                ? 'border-[#CCFF00] bg-[#CCFF00] text-[#090A0F] shadow-[3px_3px_0px_#232736] hover:brightness-105'
                : 'cursor-not-allowed border-[#232736] bg-[#171A24] text-slate-500'
            }`}
          >
            {editingExpense
              ? 'Save Changes'
              : isSolo
                ? `Log Solo Expense (${formatRupees(totalPaise)})`
                : `Split ${formatRupees(totalPaise)} & Notify Friends`}
          </button>
        </form>
      </div>
    </div>
  );
}
