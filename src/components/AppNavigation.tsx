"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookImage, Clock, Film, Home, Image, Library, PlusCircle, Settings, Users } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

const navigationItems = [
  { href: "/", icon: Home, label: "首页", placement: "bottom", showcase: false },
  { href: "/create", icon: PlusCircle, label: "创作", placement: "both", showcase: false },
  { href: "/gallery", icon: Image, label: "作品", placement: "both", showcase: true },
  { href: "/characters", icon: Users, label: "角色", placement: "both", showcase: true },
  { href: "/series", icon: Library, label: "连载", placement: "top", showcase: true },
  { href: "/animation", icon: Film, label: "动画", placement: "top", showcase: true },
  { href: "/history", icon: Clock, label: "历史记录", placement: "top", showcase: false },
  { href: "/settings", icon: Settings, label: "设置", placement: "both", showcase: false },
] as const;

const focusClassName = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function currentLocation(pathname: string, href: string) {
  if (pathname === href) return "page";
  if (href !== "/" && pathname.startsWith(`${href}/`)) return "location";
}

export function SiteHeader({ isShowcase }: { isShowcase: boolean }) {
  const pathname = usePathname();
  const items = navigationItems.filter((item) => item.placement !== "bottom" && (!isShowcase || item.showcase));

  return (
    <header className="sticky top-0 z-40 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 no-print">
      <div className="container mx-auto flex h-14 items-center justify-between gap-2 px-4">
        <Link
          href={isShowcase ? "/gallery" : "/"}
          className={`group flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg text-sm font-bold sm:text-lg ${focusClassName}`}
          aria-label={isShowcase ? "ComicPedia 作品库" : "ComicPedia 首页"}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal shadow-sm transition-shadow group-hover:shadow-md">
            <BookImage className="h-5 w-5 text-white" aria-hidden="true" />
          </span>
          <span className="text-primary-text">
            ComicPedia<span className="hidden sm:inline">{isShowcase ? " Gallery" : ""}</span>
          </span>
        </Link>

        <div className="flex items-center gap-1 sm:gap-2">
          <nav className="flex items-center gap-0.5 sm:gap-1" aria-label="主导航">
            {items.map(({ href, icon: Icon, label, placement }) => {
              const current = currentLocation(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`${placement === "both" ? "hidden md:flex" : "flex"} min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-sm transition-colors md:px-2.5 ${focusClassName} ${
                    current ? "bg-teal-soft font-semibold text-primary-text" : "text-secondary-text hover:bg-surface-raised hover:text-foreground"
                  }`}
                  aria-current={current}
                  aria-label={label}
                >
                  <Icon className={`h-4 w-4 ${current ? "stroke-[2.5] text-teal" : ""}`} aria-hidden="true" />
                  <span className="hidden md:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

export function BottomTabBar({ isShowcase }: { isShowcase: boolean }) {
  const pathname = usePathname();
  const items = navigationItems.filter((item) => item.placement !== "top" && (!isShowcase || item.showcase));

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur md:hidden no-print" aria-label="移动端导航">
      <div className="flex h-14 items-center justify-around px-2">
        {items.map(({ href, icon: Icon, label }) => {
          const current = currentLocation(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex h-12 w-14 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${focusClassName} ${
                current ? "bg-teal-soft font-semibold text-primary-text" : "text-secondary-text hover:bg-surface-raised hover:text-foreground"
              }`}
              aria-current={current}
            >
              <Icon className={`h-5 w-5 ${current ? "stroke-[2.5] text-teal" : ""}`} aria-hidden="true" />
              <span className="text-[10px] leading-none">{label}</span>
            </Link>
          );
        })}
      </div>
      <div className="h-[env(safe-area-inset-bottom)]" aria-hidden="true" />
    </nav>
  );
}
