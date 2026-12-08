import React from 'react';
import { IndianRupee, X } from 'lucide-react';

/**
 * Minimal monochrome toast notification at the top of the viewport.
 */
export function NotificationToast({ toast, onDismiss }) {
  if (!toast) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3">
      <div className="pointer-events-auto animate-toast-pop flex w-full max-w-md items-center gap-3 rounded-2xl border border-white/15 bg-[#141518]/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black">
          <IndianRupee className="h-3.5 w-3.5" strokeWidth={2.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono-num text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            {toast.header}
          </p>
          <p className="truncate text-xs text-zinc-100">{toast.message}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
          aria-label="Dismiss"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
