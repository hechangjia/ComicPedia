import { beforeEach, describe, expect, it, vi } from "vitest";

const { checkDatabaseReadyMock } = vi.hoisted(() => ({
  checkDatabaseReadyMock: vi.fn(),
}));

vi.mock("@/lib/server/db", () => ({
  checkDatabaseReady: checkDatabaseReadyMock,
}));

describe("/api/ready GET", () => {
  beforeEach(() => {
    vi.resetModules();
    checkDatabaseReadyMock.mockReset();
  });

  it("reports database readiness", async () => {
    checkDatabaseReadyMock.mockReturnValue(true);
    const { GET } = await import("@/app/api/ready/route");
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({
      status: "ready",
      checks: { database: "ok" },
    });
  });

  it("returns 503 when the database check fails", async () => {
    checkDatabaseReadyMock.mockImplementation(() => { throw new Error("database unavailable"); });
    const { GET } = await import("@/app/api/ready/route");
    const response = await GET();

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({
      status: "not_ready",
      checks: { database: "error" },
    });
  });
});
