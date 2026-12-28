import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StyleSelector } from "@/components/StyleSelector";

describe("StyleSelector", () => {
  it("keeps legacy single-style usage and identifies the primary style", () => {
    const html = renderToStaticMarkup(<StyleSelector value="flat" onChange={vi.fn()} contentType="science" />);
    expect(html).toContain("主画面风格");
    expect(html).toContain("扁平插画");
    expect(html).not.toContain("可选搭配风格");
  });

  it("shows optional companion choices and pairing guidance", () => {
    const html = renderToStaticMarkup(
      <StyleSelector value="flat" onChange={vi.fn()} companionStyle="infographic" onCompanionChange={vi.fn()} pairingMode="supporting" />,
    );
    expect(html).toContain("可选搭配风格（辅助）");
    expect(html).toContain("信息图");
    expect(html).toContain("适合百科、科学与知识图解");
  });

  it("warns when a selected companion conflicts with the primary style", () => {
    const html = renderToStaticMarkup(
      <StyleSelector value="realistic" onChange={vi.fn()} companionStyle="flat" onCompanionChange={vi.fn()} />,
    );
    expect(html).toContain("搭配冲突");
  });
  it("keeps the selected primary group visible without content recommendations", () => {
    const html = renderToStaticMarkup(<StyleSelector value="flat" onChange={vi.fn()} />);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("扁平插画");
  });

  it("accepts deliberate contrast without showing the supporting conflict warning", () => {
    const html = renderToStaticMarkup(<StyleSelector value="realistic" onChange={vi.fn()} companionStyle="flat" onCompanionChange={vi.fn()} pairingMode="contrast" panelCount={4} />);
    expect(html).not.toContain("搭配冲突");
    expect(html).toContain("第 3 格");
    expect(html).toContain("扁平插画");
  });

  it("disables every selector control while generation is running", () => {
    const html = renderToStaticMarkup(<StyleSelector value="flat" onChange={vi.fn()} companionStyle="infographic" onCompanionChange={vi.fn()} pairingMode="supporting" onPairingModeChange={vi.fn()} disabled />);
    const controls = html.match(/<button\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(5);
    expect(controls.every(control => control.includes('disabled=""'))).toBe(true);
  });

  it("prioritizes historical novel recommendations and merges content recommendations once", () => {
    const html = renderToStaticMarkup(<StyleSelector value="anime" onChange={vi.fn()} contentType="novel" recommendFor="historical" />);
    expect(html.indexOf("连环画")).toBeLessThan(html.indexOf("水墨风格"));
    expect(html).toContain("水墨风格");
    expect(html).toContain("写实风格");
    expect(html.match(/>连环画</g)).toHaveLength(1);
    expect(html.match(/>水墨风格</g)).toHaveLength(1);
  });

  it("keeps poetry genre recommendations ahead of general poetry choices", () => {
    const html = renderToStaticMarkup(<StyleSelector value="inkwash" onChange={vi.fn()} contentType="poetry" recommendFor="qu" />);
    const cards = html.split('aria-label="选择主画风"')[1];
    expect(cards).toContain(">Q版可爱<");
    expect(cards.indexOf(">Q版可爱<")).toBeLessThan(cards.indexOf(">水墨风格<"));
    expect(cards).toContain(">水彩风格<");
  });

});
