import { NextRequest, NextResponse } from "next/server";
import { readImageByKey, readImageAsBase64, resolveStoredImagePath } from "@/lib/server/imageStorage";
import { getImagePath } from "@/lib/server/db";
import path from "path";
import fs from "fs";

interface RouteParams {
  params: Promise<{ key: string }>;
}

function isMutableImageKey(key: string): boolean {
  if (key.startsWith("char_")) return true;
  if (key.endsWith("_cur")) return true;
  if (/_ref\d+$/.test(key)) return true;
  return false;
}

/** GET /api/images/[key] — 提供图片文件 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { key } = await params;
    const decodedKey = decodeURIComponent(key);

    // Authenticated artwork must stay out of shared and offline caches.
    const authConfigured = Boolean(process.env.COMICPEDIA_AUTH_USER || process.env.COMICPEDIA_AUTH_PASSWORD);
    const cacheControl = authConfigured
      ? "private, no-store"
      : isMutableImageKey(decodedKey)
        ? "public, max-age=0, must-revalidate"
        : "public, max-age=31536000, immutable";
    const headers = { "Cache-Control": cacheControl, Vary: "Accept" };

    // 优先从 images 表查路径
    const filePath = getImagePath(decodedKey);
    if (filePath) {
      const accept = request.headers.get("accept") || "";

      // 如果客户端请求 JSON / base64
      if (accept.includes("application/json")) {
        const base64 = readImageAsBase64(filePath);
        if (base64) {
          return NextResponse.json({ imageUrl: base64 }, {
            headers: { "Cache-Control": "private, no-store", Vary: "Accept" },
          });
        }
      }

      // 默认返回二进制图片
      const absPath = resolveStoredImagePath(filePath);

      if (!absPath || !fs.existsSync(absPath)) {
        return NextResponse.json({ error: "图片文件不存在" }, { status: 404 });
      }

      const buffer = fs.readFileSync(absPath);
      const ext = path.extname(absPath).slice(1);
      const mime = ext === "jpg" ? "image/jpeg" : `image/${ext}`;

      return new NextResponse(buffer, {
        headers: {
          "Content-Type": mime,
          ...headers,
        },
      });
    }

    // 降级：直接通过 key 在文件系统查找
    const found = readImageByKey(decodedKey);
    if (!found) {
      return NextResponse.json({ error: "图片不存在" }, { status: 404 });
    }

    const buffer = fs.readFileSync(found.absPath);
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": found.mime,
        ...headers,
      },
    });
  } catch (error) {
    console.error("[API /images/[key] GET]", error);
    return NextResponse.json(
      { error: "获取图片失败" },
      { status: 500 },
    );
  }
}
