import React from 'react';
import { RefreshCw, LogOut, AlertTriangle } from 'lucide-react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error.',
    };
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetSession = () => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage errors
    }
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-black px-5 py-10 text-white">
        <div className="ambient-card-neutral w-full max-w-sm rounded-[26px] p-6 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-zinc-200">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h1 className="mt-4 font-display text-xl font-bold text-white">
            Something went wrong
          </h1>
          <p className="mt-2 text-xs text-zinc-400">
            {this.state.errorMessage}
          </p>
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="brutal-btn flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-bold text-black hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload Outlays</span>
            </button>
            <button
              type="button"
              onClick={this.handleResetSession}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 py-2.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out &amp; restart</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
