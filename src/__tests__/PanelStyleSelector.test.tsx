import React from "react";
import { describe, expect, it, vi } from "vitest";
import { PanelStyleSelector } from "@/components/PanelStyleSelector";

function buttons(node: any): any[] {
  if (!node || typeof node !== "object") return [];
  return [...(node.type === "button" ? [node] : []), ...React.Children.toArray(node.props?.children).flatMap(buttons)];
}

describe("single-panel style override", () => {
  it("allows choosing an override immediately and restoring inheritance", () => {
    const onOverride = vi.fn();
    const controls = buttons(PanelStyleSelector({ globalStyle: "flat", overrideStyle: undefined, onOverride }));
    controls.find(control => control.props.children?.some?.((child: any) => child === "水墨风格")).props.onClick();
    expect(onOverride).toHaveBeenCalledWith("inkwash");
    buttons(PanelStyleSelector({ globalStyle: "flat", overrideStyle: "inkwash", onOverride }))[0].props.onClick();
    expect(onOverride).toHaveBeenLastCalledWith(undefined);
  });
  it("exposes inheritance as a pressed choice and disables every control", () => {
    const controls = buttons(PanelStyleSelector({ globalStyle: "flat", overrideStyle: undefined, onOverride: vi.fn(), disabled: true }));
    expect(controls[0].props["aria-pressed"]).toBe(true);
    expect(controls[1].props["aria-pressed"]).toBe(false);
    expect(controls.every(control => control.props.disabled)).toBe(true);
  });

});
