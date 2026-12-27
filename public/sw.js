// ComicPedia Service Worker. It only caches same-origin public shell pages and
// immutable artwork. API responses, authenticated requests, mutable image keys,
// range requests and private/no-store responses remain network-only.
const CACHE_NAME = "comicpedia-shell-v3";
const CACHE_PREFIX = "comicpedia-";
const SHELL_URLS = ["/", "/gallery", "/characters", "/settings"];
const MAX_ARTWORK_ENTRIES = 180;

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function hasCredentials(request) {
  return request.credentials === "include"
    || request.headers.has("authorization")
    || request.headers.has("cookie");
}

function isCacheableResponse(response) {
  if (!response || !response.ok) return false;
  const cacheControl = response.headers.get("cache-control") || "";
  return !/(?:no-store|private|no-cache)/i.test(cacheControl)
    && !response.headers.has("set-cookie");
}

function isMutableImage(url) {
  return url.pathname.endsWith("_cur") || /_ref\d+$/.test(url.pathname);
}

function isImmutableImage(url, request) {
  return isSameOrigin(url)
    && url.pathname.startsWith("/api/images/")
    && !isMutableImage(url)
    && request.headers.get("range") === null
    && !hasCredentials(request);
}

function trimArtworkCache(cache) {
  return cache.keys().then((keys) => {
    const artworkKeys = keys.filter((request) => new URL(request.url).pathname.startsWith("/api/images/"));
    if (artworkKeys.length <= MAX_ARTWORK_ENTRIES) return;
    return Promise.all(artworkKeys.slice(0, artworkKeys.length - MAX_ARTWORK_ENTRIES).map((request) => cache.delete(request)));
  });
}

async function cachePublicResponse(request, response, event) {
  if (!isCacheableResponse(response)) return response;
  const cache = await caches.open(CACHE_NAME);
  event.waitUntil(cache.put(request, response.clone()).then(() => trimArtworkCache(cache)));
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)))
  ));
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!isSameOrigin(url) || hasCredentials(request)) return;

  if (isImmutableImage(url, request)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        return await cachePublicResponse(request, await fetch(request), event);
      } catch {
        return new Response("Image unavailable offline", { status: 503, statusText: "Offline" });
      }
    })());
    return;
  }

  if (request.mode === "navigate" && request.headers.get("accept")?.includes("text/html")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        return await cachePublicResponse(request, await fetch(request), event);
      } catch {
        return (await cache.match(request)) || (await cache.match("/")) || Response.error();
      }
    })());
  }
});
