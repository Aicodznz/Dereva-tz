import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { isChunkOrModuleFetchError } from '../lib/lazyWithRetry';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      const isModuleLoadErr = isChunkOrModuleFetchError(this.state.error);
      let errorMessage = isModuleLoadErr
        ? "Ukurasa umechelewa kupakiwa au toleo jipya la app linapakiwa. Bonyeza 'Pakia Upya' kuendelea."
        : "Something went wrong. Please try again later.";
      
      try {
        const parsedError = JSON.parse(this.state.error?.message || "");
        if (parsedError.error && parsedError.error.includes("Missing or insufficient permissions")) {
          errorMessage = "You don't have permission to perform this action. Please check your role or contact support.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-neutral-50">
          <Card className="max-w-md w-full">
            <CardHeader className="text-center">
              <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle className="w-8 h-8" />
              </div>
              <CardTitle className="text-2xl">
                {isModuleLoadErr ? 'Sasisho la App Linapakiwa' : 'Oops! An error occurred'}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-center space-y-6">
              <p className="text-neutral-600">{errorMessage}</p>
              {!isModuleLoadErr && this.state.error && (
                <div className="text-left bg-neutral-100 p-3 rounded text-xs font-mono text-red-600 max-h-40 overflow-auto whitespace-pre-wrap">
                  {this.state.error.name}: {this.state.error.message}
                  {this.state.error.stack && (
                    <div className="mt-2 text-[10px] text-neutral-500">
                      {this.state.error.stack}
                    </div>
                  )}
                </div>
              )}
              <div className="flex flex-col gap-2">
                {isModuleLoadErr && (
                  <Button
                    variant="outline"
                    onClick={() => this.setState({ hasError: false, error: null })}
                    className="w-full"
                  >
                    Jaribu Tena
                  </Button>
                )}
                <Button 
                  onClick={() => window.location.reload()} 
                  className="w-full bg-orange-600 hover:bg-orange-700"
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  {isModuleLoadErr ? 'Pakia Upya' : 'Reload Application'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
