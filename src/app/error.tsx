"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isShowcase = process.env.NEXT_PUBLIC_SHOWCASE_MODE === "true";

  useEffect(() => {
    console.error("[RouteError] Uncaught route error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-4 text-center">
      <div className="space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-error/10 text-error">
          <AlertTriangle className="h-8 w-8" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">页面暂时无法加载</h1>
          <p className="text-sm text-secondary-text">
            请重试一次，或返回{isShowcase ? "作品库" : "首页"}。
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            重试
          </button>
          <Link
            href={isShowcase ? "/gallery" : "/"}
            className="inline-flex min-h-[44px] items-center rounded-lg border bg-surface px-4 py-2 text-sm font-semibold transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            返回{isShowcase ? "作品库" : "首页"}
          </Link>
        </div>
      </div>
    </div>
  );
}
