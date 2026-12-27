"use client";

import React from "react";
import { AlertTriangle, Home, RefreshCcw } from "lucide-react";

interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
}

export class GlobalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught client error", { error, componentStack: info.componentStack });
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <section className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-4 text-center" role="alert">
        <div className="space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-error/10 text-error">
            <AlertTriangle className="h-8 w-8" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold">页面出现异常</h1>
            <p className="text-sm text-secondary-text">页面渲染失败。你可以重试或返回首页。正在编辑的内容是否已保存，请以页面提示和草稿状态为准。</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => this.setState({ hasError: false, error: undefined })} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border bg-surface px-4 py-2 text-sm font-semibold hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <RefreshCcw className="h-4 w-4" aria-hidden="true" />
              尝试恢复
            </button>
            <button type="button" onClick={() => window.location.reload()} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <RefreshCcw className="h-4 w-4" aria-hidden="true" />
              刷新页面
            </button>
            <button type="button" onClick={() => { window.location.href = "/"; }} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border bg-surface px-4 py-2 text-sm font-semibold hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <Home className="h-4 w-4" aria-hidden="true" />
              返回首页
            </button>
          </div>
        </div>
      </section>
    );
  }
}
