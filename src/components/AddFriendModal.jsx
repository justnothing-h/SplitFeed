import React, { useState, useEffect } from 'react';
import { X, Search, Check, UserPlus, ShieldCheck } from 'lucide-react';
import { FunkyLogo } from './FunkyLogo.jsx';
import { searchRegisteredUsers } from '../lib/cloudAdapter.js';

/**
 * Verified-Only Add Friend Modal:
 * - Only registered SplitFeed users can be added (Shadow profiles disabled).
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
        setDirectoryResults(results);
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="safe-bottom animate-sheet-up max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-[#0F1013] p-4 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div>
            <span className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              VERIFIED USERS ONLY
            </span>
            <h2 className="font-display text-lg font-bold text-white">+ Add Friend</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
            aria-label="Close add friend modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isCloudActive ? (
          <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#141518] p-4 text-center">
            <ShieldCheck className="mx-auto h-6 w-6 text-zinc-400" />
            <p className="mt-2 text-xs font-medium text-white">
              Verified Cloud Account Required
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">
              Only registered SplitFeed users can be added as friends (shadow profiles are disabled). Switch to Cloud Mode and sign in to add registered friends.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={directoryQuery}
                onChange={(e) => setDirectoryQuery(e.target.value)}
                placeholder="Search registered friends by name, @handle, email..."
                autoFocus
                className="w-full rounded-xl border border-white/[0.08] bg-[#141518] py-2.5 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
              />
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {searching ? (
                <p className="py-6 text-center font-mono-num text-[10px] text-zinc-500">
                  SEARCHING REGISTERED DIRECTORY...
                </p>
              ) : directoryResults.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.08] p-5 text-center">
                  <p className="text-xs font-medium text-zinc-300">
                    No registered SplitFeed user matched.
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Only signed-up users can be added. Ask your friend to register first.
                  </p>
                </div>
              ) : (
                directoryResults.map((u) => (
                  <div
                    key={u.userId}
                    className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#141518] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FunkyLogo
                        avatarId={u.avatarId}
                        avatarUrl={u.avatarUrl}
                        accentColor={u.accentColor}
                        size={32}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          {u.displayName}
                        </p>
                        <p className="truncate font-mono-num text-[10px] text-zinc-400">
                          {u.handle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={u.alreadyAdded || addingUserId === u.userId}
                      onClick={() => handleSelectRegistered(u)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 font-mono-num text-[10px] font-bold ${
                        u.alreadyAdded
                          ? 'bg-white/[0.05] text-zinc-500'
                          : 'bg-white text-[#0A0A0C] hover:opacity-90 disabled:opacity-50'
                      }`}
                    >
                      {u.alreadyAdded ? (
                        <>
                          <Check className="h-3 w-3" /> ADDED
                        </>
                      ) : addingUserId === u.userId ? (
                        <span>ADDING...</span>
                      ) : (
                        <>
                          <UserPlus className="h-3 w-3" /> ADD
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
