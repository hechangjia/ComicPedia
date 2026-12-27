import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

const originalUser = process.env.COMICPEDIA_AUTH_USER;
const originalPassword = process.env.COMICPEDIA_AUTH_PASSWORD;

afterEach(() => {
  if (originalUser === undefined) delete process.env.COMICPEDIA_AUTH_USER;
  else process.env.COMICPEDIA_AUTH_USER = originalUser;
  if (originalPassword === undefined) delete process.env.COMICPEDIA_AUTH_PASSWORD;
  else process.env.COMICPEDIA_AUTH_PASSWORD = originalPassword;
});

describe("middleware access policy", () => {
  it("keeps probes public and uncached", async () => {
    process.env.COMICPEDIA_AUTH_USER = "admin";
    process.env.COMICPEDIA_AUTH_PASSWORD = "secret";
    const response = await middleware(new NextRequest("https://comicpedia.test/api/health"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("requires Basic auth when site credentials are configured", async () => {
    process.env.COMICPEDIA_AUTH_USER = "admin";
    process.env.COMICPEDIA_AUTH_PASSWORD = "secret";
    const response = await middleware(new NextRequest("https://comicpedia.test/api/config"));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Basic realm=\"ComicPedia\"");
  });

  it("allows valid Basic auth and marks API responses no-store", async () => {
    process.env.COMICPEDIA_AUTH_USER = "admin";
    process.env.COMICPEDIA_AUTH_PASSWORD = "secret";
    const credentials = btoa("admin:secret");
    const response = await middleware(new NextRequest("https://comicpedia.test/api/config", {
      headers: { authorization: `Basic ${credentials}` },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toContain("object-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("img-src 'self' data: blob:");
  });

  it("rejects cross-site mutations even when unauthenticated local mode is active", async () => {
    delete process.env.COMICPEDIA_AUTH_USER;
    delete process.env.COMICPEDIA_AUTH_PASSWORD;
    const response = await middleware(new NextRequest("https://comicpedia.test/api/tasks", {
      method: "POST",
      headers: { origin: "https://attacker.test", "sec-fetch-site": "cross-site" },
    }));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("leaves public versioned artwork responses cacheable when site auth is off", async () => {
    delete process.env.COMICPEDIA_AUTH_USER;
    delete process.env.COMICPEDIA_AUTH_PASSWORD;
    const response = await middleware(new NextRequest("https://comicpedia.test/output/task-1/panel-0.png"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("does not overwrite image route cache policy", async () => {
    delete process.env.COMICPEDIA_AUTH_USER;
    delete process.env.COMICPEDIA_AUTH_PASSWORD;
    const response = await middleware(new NextRequest("https://comicpedia.test/api/images/task-1_panel0_v1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("marks image responses no-store when site authentication is enabled", async () => {
    process.env.COMICPEDIA_AUTH_USER = "admin";
    process.env.COMICPEDIA_AUTH_PASSWORD = "secret";
    const response = await middleware(new NextRequest("https://comicpedia.test/api/images/task-1_panel0_v1", {
      headers: { authorization: `Basic ${btoa("admin:secret")}` },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
