import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

function loadWorker(fetchImpl: typeof fetch) {
  const listeners = new Map<string, (event: any) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    addAll: vi.fn(async (urls: string[]) => {
      urls.forEach((url) => entries.set(`https://comicpedia.test${url}`, new Response(`cached:${url}`)));
    }),
    match: vi.fn(async (request: Request | string) => entries.get(typeof request === "string" ? `https://comicpedia.test${request}` : request.url)),
    put: vi.fn(async (request: Request | string, response: Response) => {
      entries.set(typeof request === "string" ? `https://comicpedia.test${request}` : request.url, response.clone());
    }),
    keys: vi.fn(async () => Array.from(entries.keys()).map((url) => new Request(url))),
    delete: vi.fn(async (request: Request | string) => entries.delete(typeof request === "string" ? request : request.url)),
  };
  const cachesApi = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ["comicpedia-shell-v2", "comicpedia-shell-v3", "other-cache"]),
    delete: vi.fn(async () => true),
  };
  const self = {
    location: { origin: "https://comicpedia.test" },
    addEventListener: (type: string, listener: (event: any) => void) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const source = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");
  vm.runInNewContext(source, { self, caches: cachesApi, URL, Request, Response, fetch: fetchImpl, console });
  return { listeners, cache, cachesApi };
}

describe("service worker cache policy", () => {
  it("caches successful immutable image responses and waits for the write", async () => {
    const fetchMock = vi.fn(async () => new Response("png-bytes", { status: 200, headers: { "cache-control": "public, max-age=31536000" } }));
    const { listeners, cache } = loadWorker(fetchMock as typeof fetch);
    const event = createFetchEvent("https://comicpedia.test/api/images/panel-1");

    listeners.get("fetch")!(event);
    await event.responsePromise;
    await event.waitUntilPromise;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cache.put).toHaveBeenCalledOnce();
  });

  it("does not intercept mutable image keys, credentials or range requests", async () => {
    const fetchMock = vi.fn(async () => new Response("new-png"));
    const { listeners, cache } = loadWorker(fetchMock as typeof fetch);

    const mutable = createFetchEvent("https://comicpedia.test/api/images/panel_cur");
    listeners.get("fetch")!(mutable);
    expect(mutable.responsePromise).toBeUndefined();

    const authenticated = createFetchEvent("https://comicpedia.test/api/images/private", { headers: { authorization: "Bearer test" } });
    listeners.get("fetch")!(authenticated);
    expect(authenticated.responsePromise).toBeUndefined();

    const ranged = createFetchEvent("https://comicpedia.test/api/images/panel-2", { headers: { range: "bytes=0-10" } });
    listeners.get("fetch")!(ranged);
    expect(ranged.responsePromise).toBeUndefined();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("does not cache private responses", async () => {
    const fetchMock = vi.fn(async () => new Response("secret", { status: 200, headers: { "cache-control": "private, no-store" } }));
    const { listeners, cache } = loadWorker(fetchMock as typeof fetch);
    const event = createFetchEvent("https://comicpedia.test/api/images/private-key");

    listeners.get("fetch")!(event);
    await event.responsePromise;
    await event.waitUntilPromise;
    expect(cache.put).not.toHaveBeenCalled();
  });
});

function createFetchEvent(url: string, init?: RequestInit) {
  return {
    request: new Request(url, init),
    responsePromise: undefined as Promise<Response> | undefined,
    waitUntilPromise: Promise.resolve() as Promise<unknown>,
    respondWith(promise: Promise<Response>) { this.responsePromise = promise; },
    waitUntil(promise: Promise<unknown>) { this.waitUntilPromise = promise; },
  };
}
