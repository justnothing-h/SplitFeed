import React, { useState, useEffect } from 'react';
import { X, Search, Check, UserPlus, ShieldCheck } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { searchRegisteredUsers } from '../lib/cloudAdapter.js';

/**
 * Verified-Only Add Friend Modal:
 * - Only registered Outlays users can be added.
 */
export function AddFriendModal({ isOpen, onClose, onAddFriend, isCloudActive = false }) {
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [addingUserId, setAddingUserId] = useState(null);

  useEffect(() => {
    if (!isOpen || !isCloudActive) {
      setDirectoryResults([]);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const results = await searchRegisteredUsers(directoryQuery);
      if (!cancelled) {
        const sorted = [...results].sort((a, b) => {
          const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return tA - tB;
        });
        setDirectoryResults(sorted);
        setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, isCloudActive, directoryQuery]);

  if (!isOpen) return null;

  const handleSelectRegistered = async (userRow) => {
    if (userRow.alreadyAdded || addingUserId) return;
    setAddingUserId(userRow.userId);
    try {
      await onAddFriend({
        id: `friend-${Date.now()}`,
        name: userRow.displayName,
        handle: userRow.contactHint || userRow.handle,
        avatarId: userRow.avatarId,
        avatarUrl: userRow.avatarUrl || null,
        accentColor: userRow.accentColor,
        linkedUserId: userRow.userId,
      });
      setDirectoryQuery('');
      onClose();
    } finally {
      setAddingUserId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0A0A0D]">
      <div className="safe-top safe-bottom mx-auto flex h-full w-full max-w-2xl flex-col px-4 pb-5 pt-4 sm:px-6">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
          <h2 className="font-display text-xl font-bold text-white">Add Friend</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 bg-[#141418] p-2 text-zinc-300 hover:bg-white/10 hover:text-white"
            aria-label="Close add friend screen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!isCloudActive ? (
          <div className="mt-6 rounded-2xl border border-white/10 bg-[#111114] p-6 text-center">
            <ShieldCheck className="mx-auto h-6 w-6 text-zinc-300" />
            <p className="mt-2.5 text-sm font-semibold text-white">Sign In Required</p>
            <p className="mt-1 text-xs text-zinc-400">
              Sign in to Outlays to search and add friends.
            </p>
          </div>
        ) : (
          <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3">
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={directoryQuery}
                onChange={(e) => setDirectoryQuery(e.target.value)}
                placeholder="Search by name, username, or email..."
                className="w-full rounded-2xl border border-white/10 bg-[#141518] py-3 pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
              />
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pb-4">
              {!searching && directoryResults.length > 0 && (
                <p className="px-1 text-xs text-zinc-500">
                  {directoryResults.length} Outlays users · ordered by account creation date
                </p>
              )}
              {searching ? (
                <p className="py-10 text-center text-xs text-zinc-500">Searching...</p>
              ) : directoryResults.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/[0.08] p-6 text-center">
                  <p className="text-sm font-medium text-zinc-200">
                    No matching Outlays user found.
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Ask your friend to sign up on Outlays first.
                  </p>
                </div>
              ) : (
                directoryResults.map((u) => (
                  <div
                    key={u.userId}
                    className="flex items-center justify-between rounded-2xl border border-white/[0.06] bg-[#141518] px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FunkyLogo
                        avatarId={u.avatarId}
                        avatarUrl={u.avatarUrl}
                        accentColor={u.accentColor}
                        size={36}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {u.displayName}
                        </p>
                        <p className="truncate font-mono-num text-xs text-zinc-400">
                          {u.handle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={u.alreadyAdded || addingUserId === u.userId}
                      onClick={() => handleSelectRegistered(u)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                        u.alreadyAdded
                          ? 'bg-white/[0.05] text-zinc-500'
                          : 'bg-white text-[#0A0A0C] hover:opacity-90 disabled:opacity-50'
                      }`}
                    >
                      {u.alreadyAdded ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Added
                        </>
                      ) : addingUserId === u.userId ? (
                        <span>Adding...</span>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" /> Add
                        </>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
