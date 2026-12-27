import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomTabBar, SiteHeader } from "@/components/AppNavigation";

const navigation = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}));

describe("app navigation", () => {
  beforeEach(() => {
    navigation.pathname = "/";
  });

  it("keeps creation available alongside the desktop library links", () => {
    navigation.pathname = "/create";
    const html = renderToStaticMarkup(<SiteHeader isShowcase={false} />);

    expect(html).toMatch(/aria-current="page"[^>]*href="\/create"/);
    expect(html).toContain('href="/history"');
    expect(html).toContain('href="/series"');
  });

  it("marks only the matching mobile section for a nested path", () => {
    navigation.pathname = "/characters/relations";
    const html = renderToStaticMarkup(<BottomTabBar isShowcase={false} />);

    expect(html).toMatch(/aria-current="location"[^>]*href="\/characters"/);
    expect(html.match(/aria-current=/g)).toHaveLength(1);
  });

  it("does not mark a similarly named path as active", () => {
    navigation.pathname = "/characters-old";
    const html = renderToStaticMarkup(<BottomTabBar isShowcase={false} />);

    expect(html).not.toContain("aria-current=");
  });

  it("keeps app-only routes out of both showcase menus", () => {
    navigation.pathname = "/gallery";
    const html = renderToStaticMarkup(
      <>
        <SiteHeader isShowcase />
        <BottomTabBar isShowcase />
      </>,
    );

    expect(html).toContain('href="/gallery"');
    expect(html).toContain('href="/characters"');
    expect(html).toContain('href="/series"');
    for (const href of ["/", "/create", "/history", "/settings"]) {
      expect(html).not.toContain(`href="${href}"`);
    }
  });
});
