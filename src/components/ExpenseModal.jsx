import React, { useState, useMemo, useEffect, useRef } from 'react';
import { X, Check, ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { CATEGORIES, getLocalTodayISO } from '../data/constants.js';
import {
  rupeesToPaise,
  paiseToInputString,
  formatRupees,
  splitEquallyPaise,
  splitByPercentagePaise,
  validateExactSplits,
  recalculateExactSplitsAfterEdit,
} from '../engine/ledger.js';
import { getFirstName, validateNotFutureDateISO } from '../engine/immutableLedger.js';

/**
 * Outlays 3-Step Add Expense Modal (60-30-10 Theme):
 * - Step 1: Amount, Heading & Optional Note (+ non-future Date)
 * - Step 2: Who Paid & Splitting Friends (4fr circular grid)
 * - Step 3: Split Category Stickers & Confirm
 */
export function ExpenseModal({
  isOpen,
  onClose,
  onSave,
  user,
  friends,
  editingExpense = null,
  defaultFriendId = null,
  step: controlledStep,
  onStepChange,
  isSaving = false,
}) {
  const [internalStep, setInternalStep] = useState(1);
  const step = controlledStep ?? internalStep;
  const setStep = (next) => {
    const resolved = typeof next === 'function' ? next(step) : next;
    setInternalStep(resolved);
    onStepChange?.(resolved);
  };

  const [amountInput, setAmountInput] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [showNoteField, setShowNoteField] = useState(false);
  const [category, setCategory] = useState('FOOD');
  const [date, setDate] = useState(getLocalTodayISO());
  const [paidBy, setPaidBy] = useState('you');
  const [taggedFriendIds, setTaggedFriendIds] = useState([]);
  const [includeYou, setIncludeYou] = useState(true);
  const [splitMode, setSplitMode] = useState('equal'); // 'equal' | 'exact' | 'percent'
  const [exactInputs, setExactInputs] = useState({});
  const [manuallyEditedExact, setManuallyEditedExact] = useState({});
  const [percentInputs, setPercentInputs] = useState({});
  const [mobileModalMaxHeight, setMobileModalMaxHeight] = useState(null);
  const bodyScrollRef = useRef(null);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;
    const updateViewportCap = () => {
      if (window.innerWidth >= 640) {
        setMobileModalMaxHeight(null);
        return;
      }
      const vvHeight = window.visualViewport?.height || window.innerHeight;
      // Reserve ample space at the bottom for the software keyboard while anchored at the top
      const capped = Math.max(260, Math.min(Math.round(window.innerHeight * 0.62), Math.round(vvHeight - 20)));
      setMobileModalMaxHeight(capped);
    };
    updateViewportCap();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewportCap);
    window.addEventListener('resize', updateViewportCap);
    return () => {
      vv?.removeEventListener('resize', updateViewportCap);
      window.removeEventListener('resize', updateViewportCap);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);

    if (editingExpense) {
      setAmountInput(paiseToInputString(editingExpense.totalPaise));
      setTitle(editingExpense.title || '');
      const existingNote = editingExpense.note || '';
      setNote(existingNote);
      setShowNoteField(Boolean(existingNote.trim()));
      setCategory(editingExpense.category || 'FOOD');
      setDate(editingExpense.date || getLocalTodayISO());
      setPaidBy(editingExpense.paidBy || 'you');
      setSplitMode(editingExpense.splitMode || 'equal');

      const splitMembers = (editingExpense.splits || []).map((s) => s.memberId);
      setIncludeYou(splitMembers.includes('you'));
      setTaggedFriendIds(splitMembers.filter((id) => id !== 'you'));

      const nextExact = {};
      const nextEdited = {};
      const nextPct = {};
      for (const s of editingExpense.splits || []) {
        nextExact[s.memberId] = paiseToInputString(s.amountPaise);
        nextEdited[s.memberId] = true;
        if (editingExpense.totalPaise > 0) {
          nextPct[s.memberId] = String(
            Number(((s.amountPaise / editingExpense.totalPaise) * 100).toFixed(2))
          );
        }
      }
      setExactInputs(nextExact);
      setManuallyEditedExact(nextEdited);
      setPercentInputs(nextPct);
    } else {
      setAmountInput('');
      setTitle('');
      setNote('');
      setShowNoteField(false);
      setCategory('FOOD');
      setDate(getLocalTodayISO());
      setPaidBy('you');
      setIncludeYou(true);
      setTaggedFriendIds(defaultFriendId ? [defaultFriendId] : []);
      setSplitMode('equal');
      setExactInputs({});
      setManuallyEditedExact({});
      setPercentInputs({});
    }
  }, [isOpen, editingExpense, defaultFriendId]);

  // Snap scroll position immediately to top on step changes (no scroll animation)
  useEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [step]);

  const totalPaise = useMemo(() => rupeesToPaise(amountInput), [amountInput]);

  const participantIds = useMemo(() => {
    const ids = [];
    if (includeYou) ids.push('you');
    for (const fid of taggedFriendIds) {
      if (!ids.includes(fid)) ids.push(fid);
    }
    return ids;
  }, [includeYou, taggedFriendIds]);

  const isSolo = taggedFriendIds.length === 0 && paidBy === 'you' && includeYou;

  const handleModeChange = (mode) => {
    setSplitMode(mode);
    if (mode === 'percent' && participantIds.length > 0) {
      const n = participantIds.length;
      const base = Math.floor(10000 / n) / 100;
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
      const eq = splitEquallyPaise(totalPaise, participantIds);
      const seeded = {};
      for (const s of eq) seeded[s.memberId] = paiseToInputString(s.amountPaise);
      setExactInputs(seeded);
      setManuallyEditedExact({});
    }
  };

  // Re-seed exact splits equally when participants or total change cleanly
  const participantsKey = participantIds.join('|');
  useEffect(() => {
    if (splitMode !== 'exact' || editingExpense || totalPaise <= 0 || participantIds.length === 0) {
      return;
    }
    const eq = splitEquallyPaise(totalPaise, participantIds);
    const seeded = {};
    for (const s of eq) seeded[s.memberId] = paiseToInputString(s.amountPaise);
    setExactInputs(seeded);
    setManuallyEditedExact({});
  }, [participantsKey, totalPaise, splitMode, editingExpense]);

  const toggleFriend = (friendId) => {
    setTaggedFriendIds((prev) => {
      if (prev.includes(friendId)) {
        if (paidBy === friendId) return prev;
        return prev.filter((id) => id !== friendId);
      }
      return [...prev, friendId];
    });
  };

  const handlePayerChange = (newPayerId) => {
    setPaidBy(newPayerId);
    if (newPayerId !== 'you') {
      setTaggedFriendIds((prev) => (prev.includes(newPayerId) ? prev : [...prev, newPayerId]));
      setIncludeYou(true);
    }
  };

  const splitEvaluation = useMemo(() => {
    if (totalPaise <= 0 || participantIds.length === 0) {
      return { splits: [], isValid: false, message: 'Select at least 1 person' };
    }
    if (isSolo) {
      return {
        splits: [{ memberId: 'you', amountPaise: totalPaise }],
        isValid: true,
        message: 'Solo',
      };
    }
    if (splitMode === 'equal') {
      return {
        splits: splitEquallyPaise(totalPaise, participantIds),
        isValid: true,
        message: 'Equal split',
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
        message: res.isValid
          ? 'Exact amounts match'
          : `${formatRupees(Math.abs(res.remainingPaise))} ${res.remainingPaise > 0 ? 'left' : 'over'}`,
      };
    }
    const res = splitByPercentagePaise(totalPaise, participantIds, percentInputs);
    const diffPct = Number(((10000 - res.totalBps) / 100).toFixed(2));
    return {
      splits: res.splits,
      isValid: res.isValid,
      message: res.isValid ? '100%' : `${Math.abs(diffPct)}% ${diffPct > 0 ? 'left' : 'over'}`,
    };
  }, [totalPaise, participantIds, isSolo, splitMode, exactInputs, percentInputs]);

  if (!isOpen) return null;

  const todayISO = getLocalTodayISO();
  const dateCheck = validateNotFutureDateISO(date, todayISO);
  const canProceedStep1 = title.trim().length > 0 && totalPaise > 0 && dateCheck.valid;
  const canProceedStep2 = splitEvaluation.isValid && participantIds.length > 0;
  const canSubmit = canProceedStep1 && canProceedStep2;

  const getMemberInfo = (id) => {
    if (id === 'you') {
      return { id: 'you', name: 'You', avatarId: user.avatarId, avatarUrl: user.avatarUrl };
    }
    const f = friends.find((fr) => fr.id === id);
    return f || { id, name: 'Friend', avatarId: 'orb', avatarUrl: null };
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSaving) return;
    if (step < 3) {
      if ((step === 1 && canProceedStep1) || (step === 2 && canProceedStep2)) {
        setStep(step + 1);
      }
      return;
    }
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
      note: note.trim(),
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

  const selectableCategories = CATEGORIES.filter((c) => c.inPicker);
  const activeCategoryMeta =
    selectableCategories.find((c) => c.id === category) || selectableCategories[0];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/85 px-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm sm:items-center sm:p-4">
      <div
        style={mobileModalMaxHeight ? { maxHeight: `${mobileModalMaxHeight}px` } : undefined}
        className="flex max-h-[62dvh] w-full max-w-lg flex-col overflow-hidden rounded-[26px] border border-white/10 bg-[#0A0A0D] shadow-2xl sm:max-h-[88dvh]"
      >
        {/* Clean Step Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="rounded-full border border-white/15 p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                aria-label="Previous step"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {editingExpense ? 'Edit Expense' : 'Add Expense'}
              </h2>
              <p className="text-xs text-zinc-400">
                Step {step} of 3 ·{' '}
                {step === 1
                  ? 'Amount & details'
                  : step === 2
                    ? 'Payer & split'
                    : 'Category'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3-Segment Progress Pill */}
        <div className="grid shrink-0 grid-cols-3 gap-1.5 px-5 pt-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1 rounded-full ${idx <= step ? 'bg-white' : 'bg-white/10'}`}
            />
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div ref={bodyScrollRef} className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
            {/* STEP 1: Amount, Heading (+ Book Icon for Note), Date */}
            {step === 1 && (
              <>
                <div className="rounded-2xl border border-white/10 bg-[#121216] p-3.5 sm:p-4">
                  <label className="block text-xs font-medium text-zinc-400">Amount</label>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono-num text-3xl font-bold text-zinc-400">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      autoFocus
                      className="w-full bg-transparent font-mono-num text-3xl font-bold text-white placeholder:text-zinc-600 focus:outline-none sm:text-4xl"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                    Heading
                  </label>
                  <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#121216] px-4 py-2.5 focus-within:border-white">
                    <input
                      type="text"
                      placeholder="Tea, Food, Cab, Groceries..."
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-zinc-600 focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNoteField((prev) => !prev)}
                      className={`shrink-0 rounded-xl p-1.5 transition-colors ${
                        showNoteField || note.trim()
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                      }`}
                      aria-label="Toggle extra note"
                      title="Add note"
                    >
                      <BookOpen className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {showNoteField && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                      Extra note
                    </label>
                    <input
                      type="text"
                      placeholder="Add an optional note..."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-2xl border border-white/10 bg-[#121216] px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    max={todayISO}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-2xl border border-white/10 bg-[#121216] px-4 py-2.5 font-mono-num text-sm text-white focus:border-white focus:outline-none"
                    required
                  />
                  {!dateCheck.valid && (
                    <p className="mt-1.5 text-xs text-[#F87171]">{dateCheck.reason}</p>
                  )}
                </div>
              </>
            )}

            {/* STEP 2: Who Paid (single-line horizontal row) & Split With (4fr grid) */}
            {step === 2 && (
              <>
                <div>
                  <label className="mb-2 block text-xs font-medium text-zinc-400">
                    Who paid?
                  </label>
                  <div className="no-scrollbar flex items-center gap-3.5 overflow-x-auto pb-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handlePayerChange('you')}
                      className="flex w-14 shrink-0 flex-col items-center gap-1.5 focus:outline-none"
                    >
                      <div
                        className={`relative flex h-13 w-13 items-center justify-center rounded-full p-[2px] ${
                          paidBy === 'you'
                            ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0A0A0D]'
                            : 'border border-white/15 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <FunkyLogo
                          avatarId={user.avatarId}
                          avatarUrl={user.avatarUrl}
                          accentColor="#FFFFFF"
                          size={44}
                        />
                      </div>
                      <span
                        className={`max-w-full truncate text-xs ${
                          paidBy === 'you' ? 'font-bold text-white' : 'text-zinc-400'
                        }`}
                      >
                        You
                      </span>
                    </button>

                    {friends.map((f) => {
                      const active = paidBy === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => handlePayerChange(f.id)}
                          className="flex w-14 shrink-0 flex-col items-center gap-1.5 focus:outline-none"
                        >
                          <div
                            className={`relative flex h-13 w-13 items-center justify-center rounded-full p-[2px] ${
                              active
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0A0A0D]'
                                : 'border border-white/15 opacity-70 hover:opacity-100'
                            }`}
                          >
                            <FunkyLogo
                              avatarId={f.avatarId}
                              avatarUrl={f.avatarUrl}
                              accentColor="#E4E4E7"
                              size={44}
                            />
                          </div>
                          <span
                            className={`max-w-full truncate text-xs ${
                              active ? 'font-bold text-white' : 'text-zinc-400'
                            }`}
                          >
                            {getFirstName(f.name)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-400">
                      Split with
                    </label>
                    <span className="text-xs font-semibold text-white">
                      {isSolo ? 'Solo' : `${participantIds.length} people`}
                    </span>
                  </div>

                  {/* Circular 4fr Grid */}
                  <div className="grid grid-cols-4 gap-3">
                    <button
                      type="button"
                      disabled={paidBy !== 'you'}
                      onClick={() => setIncludeYou((prev) => !prev)}
                      className={`flex flex-col items-center gap-1.5 focus:outline-none ${
                        paidBy !== 'you' ? 'cursor-not-allowed opacity-90' : ''
                      }`}
                    >
                      <div
                        className={`relative flex h-14 w-14 items-center justify-center rounded-full p-[2px] ${
                          includeYou
                            ? 'ring-2 ring-[#4ADE80] ring-offset-2 ring-offset-[#0A0A0D]'
                            : 'border border-dashed border-white/20 opacity-50'
                        }`}
                      >
                        <FunkyLogo
                          avatarId={user.avatarId}
                          avatarUrl={user.avatarUrl}
                          accentColor="#FFFFFF"
                          size={48}
                        />
                        {includeYou && (
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#4ADE80] text-black">
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                      <span className="max-w-full truncate text-xs font-medium text-zinc-200">
                        You
                      </span>
                    </button>

                    {friends.map((f) => {
                      const tagged = taggedFriendIds.includes(f.id);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => toggleFriend(f.id)}
                          className="flex flex-col items-center gap-1.5 focus:outline-none"
                        >
                          <div
                            className={`relative flex h-14 w-14 items-center justify-center rounded-full p-[2px] ${
                              tagged
                                ? 'ring-2 ring-[#4ADE80] ring-offset-2 ring-offset-[#0A0A0D]'
                                : 'border border-white/15 opacity-60 hover:opacity-100'
                            }`}
                          >
                            <FunkyLogo
                              avatarId={f.avatarId}
                              avatarUrl={f.avatarUrl}
                              accentColor="#E4E4E7"
                              size={48}
                            />
                            {tagged && (
                              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#4ADE80] text-black">
                                <Check className="h-3 w-3" strokeWidth={3} />
                              </span>
                            )}
                          </div>
                          <span
                            className={`max-w-full truncate text-xs ${
                              tagged ? 'font-semibold text-white' : 'text-zinc-400'
                            }`}
                          >
                            {getFirstName(f.name)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!isSolo && participantIds.length > 0 && (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-[#121216] p-3.5">
                    <div className="grid grid-cols-3 gap-1 rounded-full bg-black p-1">
                      {[
                        { id: 'equal', label: 'Equal' },
                        { id: 'exact', label: 'Exact ₹' },
                        { id: 'percent', label: '%' },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => handleModeChange(mode.id)}
                          className={`rounded-full py-1.5 text-xs font-semibold ${
                            splitMode === mode.id
                              ? 'bg-white text-black'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      {participantIds.map((pid) => {
                        const member = getMemberInfo(pid);
                        const computed =
                          splitEvaluation.splits.find((s) => s.memberId === pid)?.amountPaise ?? 0;

                        return (
                          <div
                            key={pid}
                            className="flex items-center justify-between gap-2 rounded-xl bg-black/40 px-3 py-2"
                          >
                            <span className="truncate text-sm font-medium text-zinc-200">
                              {pid === 'you' ? 'You' : getFirstName(member.name)}
                            </span>

                            {splitMode === 'equal' && (
                              <span className="font-mono-num text-sm font-bold text-white">
                                {formatRupees(computed)}
                              </span>
                            )}

                            {splitMode === 'exact' && (
                              <div className="flex items-center gap-1">
                                <span className="font-mono-num text-xs text-zinc-500">₹</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  inputMode="decimal"
                                  value={exactInputs[pid] ?? ''}
                                  onChange={(e) => {
                                    const res = recalculateExactSplitsAfterEdit({
                                      totalPaise,
                                      participantIds,
                                      currentExactInputs: exactInputs,
                                      manuallyEditedMap: manuallyEditedExact,
                                      editedMemberId: pid,
                                      rawValue: e.target.value,
                                    });
                                    setExactInputs(res.exactInputs);
                                    setManuallyEditedExact(res.manuallyEditedMap);
                                  }}
                                  className="w-24 rounded-lg border border-white/15 bg-[#121216] px-2.5 py-1 text-right font-mono-num text-sm font-bold text-white focus:border-white focus:outline-none"
                                />
                              </div>
                            )}

                            {splitMode === 'percent' && (
                              <div className="flex items-center gap-2">
                                <span className="font-mono-num text-xs text-zinc-400">
                                  {formatRupees(computed)}
                                </span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="100"
                                  inputMode="decimal"
                                  value={percentInputs[pid] ?? ''}
                                  onChange={(e) =>
                                    setPercentInputs((prev) => ({ ...prev, [pid]: e.target.value }))
                                  }
                                  className="w-16 rounded-lg border border-white/15 bg-[#121216] px-2 py-1 text-right font-mono-num text-xs font-bold text-white focus:border-white focus:outline-none"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {!splitEvaluation.isValid && (
                      <p className="text-center text-xs font-medium text-[#F87171]">
                        {splitEvaluation.message}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}

            {/* STEP 3: Category Stickers (4fr UI Rule) + Confirm */}
            {step === 3 && (
              <>
                <div>
                  <label className="mb-2.5 block text-xs font-medium text-zinc-400">
                    Category
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {selectableCategories.map((cat) => {
                      const active = category === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategory(cat.id)}
                          className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2.5 ${
                            active
                              ? 'border-white bg-white text-black'
                              : 'border-white/10 bg-[#121216] text-zinc-300 hover:border-white/30'
                          }`}
                        >
                          <span className="text-lg leading-none">{cat.emoji}</span>
                          <span className="truncate text-[11px] font-semibold">{cat.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Review Capsule */}
                <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#121216] px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {activeCategoryMeta.emoji} {title.trim()}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {isSolo
                        ? 'Solo expense'
                        : `${participantIds.length} people · Paid by ${
                            paidBy === 'you' ? 'You' : getFirstName(getMemberInfo(paidBy).name)
                          }`}
                    </p>
                  </div>
                  <span className="font-mono-num text-lg font-bold text-white">
                    {formatRupees(totalPaise)}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Sticky Footer: Next / Split / Save button ALWAYS visible */}
          <div className="shrink-0 border-t border-white/[0.08] bg-[#0A0A0D] px-4 py-3 sm:px-5">
            {step === 1 && (
              <button
                type="submit"
                disabled={!canProceedStep1}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black disabled:opacity-35"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            {step === 2 && (
              <button
                type="submit"
                disabled={!canProceedStep2}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black disabled:opacity-35"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            {step === 3 && (
              <button
                type="submit"
                disabled={!canSubmit || isSaving}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3.5 text-base font-bold text-black disabled:opacity-35"
              >
                {isSaving
                  ? 'Saving...'
                  : editingExpense
                    ? 'Save Changes'
                    : isSolo
                      ? `Add ${formatRupees(totalPaise)}`
                      : `Split ${formatRupees(totalPaise)}`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
