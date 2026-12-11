import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error) {
    console.error('App error boundary caught:', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#0B1120] text-slate-100 p-6">
          <div className="max-w-md w-full bg-[#141D33] border border-white/15 rounded-xl p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-white">
              Váratlan hiba történt
            </h1>
            <p className="text-sm text-slate-300">
              A fiók vagy a játék betöltése közben hiba lépett fel. Frissítsd az oldalt az
              újrapróbálkozáshoz.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1120] font-bold text-sm cursor-pointer"
            >
              Oldal újratöltése
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
