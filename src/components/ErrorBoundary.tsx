import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Home, RefreshCw, RotateCcw } from 'lucide-react';
import { isChunkOrModuleFetchError } from '../lib/lazyWithRetry';

interface Props {
  children: React.ReactNode;
  /** Optional custom fallback (e.g. `null` for silent bulkhead isolation of non-critical widgets). */
  fallback?: React.ReactNode;
  /** Layout mode: `fullscreen` for root/standalone routes, `inline` for routes inside the app shell. */
  variant?: 'fullscreen' | 'inline';
  /** Changing this key automatically resets the boundary (e.g. current pathname). */
  resetKey?: string | number;
  /** Friendly Kiswahili name of the protected section shown in error copy. */
  sectionLabel?: string;
  /** Optional handler to navigate safely back home without a full browser reload. */
  onNavigateHome?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

function getFriendlyErrorCopy(error: Error | null, sectionLabel?: string) {
  const isModuleLoadErr = isChunkOrModuleFetchError(error);
  if (isModuleLoadErr) {
    return {
      isModuleLoadErr: true,
      title: 'Sasisho la App Linapakiwa',
      message:
        "Ukurasa umechelewa kupakiwa au toleo jipya la app linapakiwa. Bonyeza 'Pakia Upya' kuendelea.",
    };
  }

  let message = sectionLabel
    ? `Samahani, sehemu ya ${sectionLabel} imepata hitilafu ya muda. Unaweza kujaribu tena au kurudi nyumbani.`
    : 'Samahani, kuna hitilafu ya muda imetokea. Unaweza kujaribu tena au kupakia upya ukurasa.';

  try {
    const parsedError = JSON.parse(error?.message || '');
    if (
      typeof parsedError?.error === 'string' &&
      parsedError.error.includes('Missing or insufficient permissions')
    ) {
      message =
        'Huna ruhusa ya kufanya kitendo hiki. Tafadhali hakikisha akaunti yako ina kibali sahihi au wasiliana na msaada.';
    }
  } catch {
    // Error message is plain text, not JSON
  }

  return {
    isModuleLoadErr: false,
    title: 'Samahani, kuna hitilafu',
    message,
  };
}

export default class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    const scope = this.props.sectionLabel ? ` [${this.props.sectionLabel}]` : '';
    console.error(`Uncaught error${scope}:`, error, errorInfo);
  }

  public componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
      return;
    }
    window.location.assign('/');
  };

  public render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback !== undefined) {
      return this.props.fallback;
    }

    const { variant = 'fullscreen', sectionLabel } = this.props;
    const { isModuleLoadErr, title, message } = getFriendlyErrorCopy(this.state.error, sectionLabel);
    const isInline = variant === 'inline';
    const showDevDetails = Boolean(import.meta.env.DEV && !isModuleLoadErr && this.state.error);

    return (
      <div
        className={
          isInline
            ? 'min-h-[60vh] flex items-center justify-center p-4'
            : 'min-h-screen flex items-center justify-center p-4 bg-neutral-50 dark:bg-[#0a0a0f]'
        }
      >
        <Card className="max-w-md w-full border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14141d] shadow-lg">
          <CardHeader className="text-center pb-3">
            <div className="w-14 h-14 bg-orange-100 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <CardTitle className="text-xl font-bold text-neutral-900 dark:text-white">
              {title}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-5">
            <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {message}
            </p>
            {showDevDetails && this.state.error && (
              <div className="text-left bg-neutral-100 dark:bg-black/40 p-3 rounded-lg text-xs font-mono text-red-600 dark:text-red-400 max-h-36 overflow-auto whitespace-pre-wrap">
                {this.state.error.name}: {this.state.error.message}
              </div>
            )}
            <div className="flex flex-col gap-2">
              <Button
                variant="default"
                onClick={this.handleRetry}
                className="w-full bg-orange-600 hover:bg-orange-700 text-white"
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Jaribu Tena
              </Button>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={this.handleGoHome}
                  className="flex-1"
                >
                  <Home className="w-4 h-4 mr-1.5" />
                  Nyumbani
                </Button>
                <Button
                  variant="outline"
                  onClick={() => window.location.reload()}
                  className="flex-1"
                >
                  <RefreshCw className="w-4 h-4 mr-1.5" />
                  Pakia Upya
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }
}
