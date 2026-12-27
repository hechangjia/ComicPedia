import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ErrorAlert } from "@/components/ErrorAlert";

describe("ErrorAlert", () => {
  it("exposes an assertive alert with an accessible dismiss control", () => {
    const html = renderToStaticMarkup(
      <ErrorAlert
        message="请求失败"
        onClose={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('aria-label="重试"');
    expect(html).toContain('aria-label="关闭"');
  });
});
