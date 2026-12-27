import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Series } from "@/lib/series";

const state = vi.hoisted(() => ({
  query: "",
  replace: vi.fn(),
  currentSeries: null as { id: string; series: Series } | null,
}));

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (value: unknown) => [value === null ? state.currentSeries : value, vi.fn()],
  useEffect: () => {},
  useCallback: (fn: unknown) => fn,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.query),
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/hooks/useAPIConfig", () => ({
  useConfigCheck: () => ({ hasLLM: true, hasImage: true, isLoaded: true }),
}));
vi.mock("@/components/ScienceForm", () => ({
  ScienceForm: ({ initialTopic, initialStyle, seriesId }: { initialTopic: string; initialStyle?: string; seriesId?: string }) => (
    <span data-series={seriesId} data-topic={initialTopic} data-style={initialStyle} />
  ),
}));
vi.mock("@/components/OnboardingGuide", () => ({ OnboardingGuide: () => null }));
vi.mock("@/components/TemplatePanel", () => ({ TemplatePanel: () => null }));
vi.mock("@/components/InspirationSquare", () => ({ InspirationSquare: () => null }));
vi.mock("@/lib/client/db", () => ({ getSeries: vi.fn() }));

import { FormLayout } from "@/components/FormLayout";

type ButtonProps = React.ComponentProps<"button">;

function buttons(node: React.ReactNode): React.ReactElement<ButtonProps>[] {
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return [];
  const descendants = React.Children.toArray(node.props.children).flatMap(buttons);
  return node.type === "button" ? [node as React.ReactElement<ButtonProps>, ...descendants] : descendants;
}

describe("creation navigation", () => {
  beforeEach(() => {
    state.query = "";
    state.replace.mockClear();
    state.currentSeries = null;
  });

  it("switches content mode while preserving the topic and series URL parameters", () => {
    state.query = "mode=science&series=series-a&topic=New+episode";
    const poetry = buttons(FormLayout({})).find((button) => renderToStaticMarkup(button).includes("诗词漫画"));
    expect(poetry).toBeDefined();
    poetry?.props.onClick?.({} as React.MouseEvent<HTMLButtonElement>);
    expect(state.replace).toHaveBeenCalledWith("/create?mode=poetry&series=series-a&topic=New+episode", { scroll: false });
  });

  it("prefills the explicit topic and carries the series ID and style to the form", () => {
    state.query = "series=series-a&topic=New+episode";
    state.currentSeries = {
      id: "series-a",
      series: {
        id: "series-a",
        title: "Universe",
        description: "Space stories",
        contentType: "science",
        style: "watercolor",
        episodes: [],
        createdAt: "2026-12-27T00:00:00Z",
        updatedAt: "2026-12-27T00:00:00Z",
      },
    };
    const html = renderToStaticMarkup(FormLayout({}));
    expect(html).toContain('data-series="series-a"');
    expect(html).toContain('data-topic="New episode"');
    expect(html).toContain('data-style="watercolor"');
  });

  it("prefills a topic without requiring a series", () => {
    state.query = "mode=science&topic=Light+and+color";
    const html = renderToStaticMarkup(FormLayout({}));
    expect(html).toContain('data-topic="Light and color"');
    expect(html).not.toContain("data-series=");
  });
});
