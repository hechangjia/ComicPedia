import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { GlobalErrorBoundary } from "@/components/GlobalErrorBoundary";
import { BottomTabBar, SiteHeader } from "@/components/AppNavigation";
import { ToastProvider } from "@/components/ui/Toast";
import { STYLE_ORDER } from "@/lib/config/styles";

export const metadata: Metadata = {
  title: "ComicPedia - AI 漫画生成器",
  description: `AI 驱动的漫画生成器：输入任意主题，自动生成完整漫画。支持科普、百科、诗词、小说、小红书，${STYLE_ORDER.length} 种画风自由组合。`,
  manifest: "/manifest.json",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "ComicPedia",
  },
  openGraph: {
    title: "ComicPedia - AI Comic Generator",
    description: "Turn any topic into a full comic — AI writes the storyboard, generates the art, and reviews quality automatically.",
    type: "website",
    locale: "zh_CN",
    siteName: "ComicPedia",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "ComicPedia" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ComicPedia - AI Comic Generator",
    description: "Turn any topic into a full comic — AI writes the storyboard, generates the art, and reviews quality automatically.",
    images: ["/og-image.png"],
  },
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
};

export const viewport: Viewport = {
  themeColor: "#3d8b84",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isShowcase = process.env.NEXT_PUBLIC_SHOWCASE_MODE === "true";

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="min-h-screen bg-background antialiased">
        <ThemeProvider>
          <ToastProvider>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-lg focus:text-sm"
            >
              跳转到主内容
            </a>
            <SiteHeader isShowcase={isShowcase} />
            <main id="main-content" tabIndex={-1} className="container mx-auto scroll-mt-14 px-4 pt-6 pb-[calc(var(--mobile-nav-height)+1.5rem)] sm:pt-8 md:pb-8">
              <GlobalErrorBoundary>{children}</GlobalErrorBoundary>
            </main>
            <BottomTabBar isShowcase={isShowcase} />
            <ServiceWorkerRegistrar />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
