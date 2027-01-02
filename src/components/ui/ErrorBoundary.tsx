import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('Unhandled UI error caught by ErrorBoundary:', error.message);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full bg-white border border-[#E8EAED] rounded-3xl p-8 text-center shadow-sm space-y-5">
          <div className="w-14 h-14 rounded-full bg-[#FFEBEE] text-[#C62828] flex items-center justify-center mx-auto">
            <AlertTriangle size={28} />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-extrabold text-[#1A1A2E]">Something went wrong</h1>
            <p className="text-sm text-[#5F6368]">
              An unexpected error interrupted this page. Your registrations and saved data are safe.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4285F4] text-white text-sm font-semibold hover:bg-[#3367D6] transition-colors cursor-pointer"
            >
              <RefreshCw size={15} /> Reload Page
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E8EAED] bg-white text-[#1A1A2E] text-sm font-semibold hover:bg-[#F8F9FA] transition-colors cursor-pointer"
            >
              <Home size={15} /> Go Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
