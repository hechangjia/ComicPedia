import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { isUrlSafeMock, sanitizeProxyErrorMock, downloadProviderImageMock, ImageGenerationServiceErrorMock } = vi.hoisted(() => {
  class ImageGenerationServiceErrorMock extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    isUrlSafeMock: vi.fn(),
    sanitizeProxyErrorMock: vi.fn(),
    downloadProviderImageMock: vi.fn(),
    ImageGenerationServiceErrorMock,
  };
});

vi.mock("@/lib/security", () => ({
  isUrlSafe: isUrlSafeMock,
  sanitizeProxyError: sanitizeProxyErrorMock,
}));

vi.mock("@/lib/server/imageGenerationService", () => ({
  downloadProviderImage: downloadProviderImageMock,
  ImageGenerationServiceError: ImageGenerationServiceErrorMock,
}));

describe("/api/proxy-image POST", () => {
  beforeEach(() => {
    isUrlSafeMock.mockReset();
    sanitizeProxyErrorMock.mockReset();
    downloadProviderImageMock.mockReset();
    isUrlSafeMock.mockReturnValue({ safe: true });
    sanitizeProxyErrorMock.mockReturnValue("认证失败，请检查 API Key 是否正确");
  });


  it("requires a url", async () => {
    const { POST } = await import("@/app/api/proxy-image/route");
    const request = new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({}),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Missing url" });
  });

  it("rejects unsafe urls before attempting any fetch", async () => {
    isUrlSafeMock.mockReturnValue({ safe: false, reason: "目标地址不允许访问" });

    const { POST } = await import("@/app/api/proxy-image/route");
    const request = new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({ url: "http://169.254.169.254/latest/meta-data" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "目标地址不允许访问" });
    expect(downloadProviderImageMock).not.toHaveBeenCalled();
  });

  it("returns 502 with sanitized error when all fetch strategies fail", async () => {
    downloadProviderImageMock.mockResolvedValue(null);

    const { POST } = await import("@/app/api/proxy-image/route");
    const request = new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({ url: "http://cdn.example.com/image.png" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(502);
    expect(sanitizeProxyErrorMock).toHaveBeenCalledWith(403);
    await expect(response.json()).resolves.toEqual({
      error: "认证失败，请检查 API Key 是否正确",
    });
  });

  it("returns binary image responses with cache disabled", async () => {
    downloadProviderImageMock.mockResolvedValue({
      buffer: new Uint8Array([1, 2, 3]).buffer,
      contentType: "image/webp",
    });

    const { POST } = await import("@/app/api/proxy-image/route");
    const request = new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({ url: "https://cdn.example.com/image.webp" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(await response.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);
  });

  it("rejects oversized images", async () => {
    downloadProviderImageMock.mockRejectedValue(new ImageGenerationServiceErrorMock("Image too large", 413));

    const { POST } = await import("@/app/api/proxy-image/route");
    const request = new NextRequest("http://localhost:3000/api/proxy-image", {
      method: "POST",
      body: JSON.stringify({ url: "https://cdn.example.com/huge.png" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: "Image too large" });
  });
});
