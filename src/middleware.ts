import { NextRequest, NextResponse } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PUBLIC_PROBE_PATHS = new Set(["/api/health", "/api/ready"]);
const encoder = new TextEncoder();

function siteAuthConfigured(): { username: string; password: string } | null {
  const username = process.env.COMICPEDIA_AUTH_USER;
  const password = process.env.COMICPEDIA_AUTH_PASSWORD;
  if (!username && !password) return null;
  if (!username || !password) return { username: "", password: "" };
  return { username, password };
}

async function isAuthorized(request: NextRequest, credentials: { username: string; password: string }): Promise<boolean> {
  const supplied = request.headers.get("authorization")?.match(/^Basic +([A-Za-z0-9+/]+={0,2})$/i)?.[1];
  if (!supplied) return false;

  let suppliedBytes: Uint8Array<ArrayBuffer>;
  try {
    suppliedBytes = Uint8Array.from(atob(supplied), (character) => character.charCodeAt(0));
  } catch {
    return false;
  }
  const expectedBytes = encoder.encode(`${credentials.username}:${credentials.password}`);
  const [actual, expected] = await Promise.all([
    crypto.subtle.digest("SHA-256", suppliedBytes),
    crypto.subtle.digest("SHA-256", expectedBytes),
  ]);
  const actualHash = new Uint8Array(actual);
  const expectedHash = new Uint8Array(expected);
  let difference = 0;
  for (let index = 0; index < expectedHash.length; index++) {
    difference |= actualHash[index] ^ expectedHash[index];
  }
  return difference === 0;
}

function expectedOrigin(request: NextRequest): string | null {
  const host = request.headers.get("host");
  if (!host) return request.nextUrl.origin;
  if (/[\s/@\\?#,]/.test(host)) return null;
  try {
    return new URL(`${request.nextUrl.protocol}//${host}`).origin;
  } catch {
    return null;
  }
}

function isSameOriginMutation(request: NextRequest): boolean {
  if (!MUTATING_METHODS.has(request.method) || !request.nextUrl.pathname.startsWith("/api/")) return true;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site" || fetchSite === "same-site") return false;
  const origin = request.headers.get("origin");
  return !origin || origin === expectedOrigin(request);
}

/**
 * Next.js 中间件：注入安全响应头。
 * 覆盖所有页面和 API 路由（排除静态资源）。
 */
export async function middleware(request: NextRequest) {
  const isProbe = PUBLIC_PROBE_PATHS.has(request.nextUrl.pathname);
  const credentials = siteAuthConfigured();
  if (!isProbe && credentials) {
    if (!credentials.username || !credentials.password || credentials.username.includes(":")) {
      return NextResponse.json(
        { error: "站点认证配置不完整" },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!await isAuthorized(request, credentials)) {
      return NextResponse.json(
        { error: "需要站点认证" },
        {
          status: 401,
          headers: {
            "WWW-Authenticate": 'Basic realm="ComicPedia", charset="UTF-8"',
            "Cache-Control": "no-store",
          },
        },
      );
    }
  }

  if (!isSameOriginMutation(request)) {
    return NextResponse.json(
      { error: "拒绝跨站修改请求" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.next();

  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-XSS-Protection", "0");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "geolocation=(), microphone=(), camera=()",
  );
  // CSP：保留 Next.js/Tailwind 所需的 inline/eval 能力，同时禁止对象、嵌入和跨站表单提交。
  response.headers.set(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http: https:; connect-src 'self' http: https:; font-src 'self';",
  );
  const isImageApi = request.nextUrl.pathname.startsWith("/api/images/");
  if (request.nextUrl.pathname.startsWith("/api/") && (!isImageApi || credentials)) {
    response.headers.set("Cache-Control", "no-store");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
