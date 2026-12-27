import { NextResponse } from "next/server";

/** GET /api/ready — readiness probe that verifies the durable database is usable. */
export async function GET() {
  try {
    const { checkDatabaseReady } = await import("@/lib/server/db");
    if (!checkDatabaseReady()) throw new Error("database readiness query failed");
    return NextResponse.json({
      status: "ready",
      checks: { database: "ok" },
      timestamp: new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[API /ready GET]", error);
    return NextResponse.json({
      status: "not_ready",
      checks: { database: "error" },
      timestamp: new Date().toISOString(),
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
