import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StyleSwitcher } from "@/components/result/StyleSwitcher";

describe("StyleSwitcher", () => {
  it("shows the persisted primary and companion combination", () => {
    const html = renderToStaticMarkup(<StyleSwitcher currentStyle="flat" companionStyle="infographic" pairingMode="supporting" panelCount={4} generatingAll={false} onChangeStyle={vi.fn()} />);
    expect(html).toContain("扁平插画 + 手绘信息图");
    expect(html).toContain("画面风格");
  });

  it("keeps the switcher available when the current style is selected", () => {
    const html = renderToStaticMarkup(<StyleSwitcher currentStyle="anime" generatingAll={false} onChangeStyle={vi.fn()} />);
    expect(html).toContain("日系动漫");
    expect(html).toContain("更换风格或搭配");
  });
});
