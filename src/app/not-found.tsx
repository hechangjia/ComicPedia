import Link from "next/link";
import { ArrowLeft, SearchX } from "lucide-react";

export default function NotFound() {
  const isShowcase = process.env.NEXT_PUBLIC_SHOWCASE_MODE === "true";

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-4 text-center">
      <div className="space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-surface-raised text-muted-foreground">
          <SearchX className="h-8 w-8" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal">404</p>
          <h1 className="text-xl font-semibold">找不到这个页面</h1>
          <p className="text-sm text-secondary-text">
            页面可能已被移动，或链接中的地址不完整。
          </p>
        </div>
        <Link
          href={isShowcase ? "/gallery" : "/"}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          返回{isShowcase ? "作品库" : "首页"}
        </Link>
      </div>
    </div>
  );
}
