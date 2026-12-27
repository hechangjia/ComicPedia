import { NextRequest, NextResponse } from "next/server";
import { isUrlSafe, sanitizeProxyError } from "@/lib/security";

import { downloadProviderImage, ImageGenerationServiceError } from "@/lib/server/imageGenerationService";

/**
 * Image download proxy — fetches external image URLs server-side.
 * Solves CSP (connect-src) and CORS issues when the browser needs to
 * convert an external image URL to base64.
 * Tries multiple strategies: original URL, https upgrade, browser-like UA.
 */
export async function POST(request: NextRequest) {
  try {
    const { url } = await request.json();

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "Missing url" }, { status: 400 });
    }

    // SSRF protection
    const urlCheck = isUrlSafe(url);
    if (!urlCheck.safe) {
      return NextResponse.json({ error: urlCheck.reason }, { status: 400 });
    }

    const result = await downloadProviderImage(url);

    if (!result) {
      console.warn("[Proxy-Image] All fetch strategies failed");
      return NextResponse.json(
        { error: sanitizeProxyError(403) },
        { status: 502 },
      );
    }

    const { buffer, contentType } = result;

    return new NextResponse(buffer, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-cache",
      },
    });
  } catch (error) {
    if (error instanceof ImageGenerationServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[Proxy-Image] Fetch failed");
    return NextResponse.json({ error: "Failed to fetch image" }, { status: 500 });
  }
}
