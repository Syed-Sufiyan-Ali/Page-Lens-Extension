import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  override componentDidCatch(error: Error) {
    console.error('[PageLens UI error]', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FBF7F2] text-[#241016] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#E5D8CE] bg-[#FFFFFF] p-6 space-y-4">
            <h1 className="font-display text-xl font-semibold">
              Something interrupted PageLens
            </h1>
            <p className="text-sm leading-relaxed text-[#5E4B50]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-[#5C1025] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#3B0A16] cursor-pointer"
            >
              Reload PageLens
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
