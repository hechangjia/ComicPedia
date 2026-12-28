import { NextRequest, NextResponse } from "next/server";
import { getAllSeriesList, upsertSeries } from "@/lib/server/db";
import type { Series } from "@/lib/series";
import { isJsonObject, parseJsonObject, validateSeriesSnapshot } from "@/lib/server/requestValidation";
import { fileRefsToUrls } from "@/lib/server/imageExtractor";

/** GET /api/series — 获取所有连载 */
export async function GET() {
  try {
    const seriesList = getAllSeriesList();
    return NextResponse.json(fileRefsToUrls(seriesList));
  } catch (error) {
    console.error("[API /series GET]", error);
    return NextResponse.json(
      { error: "获取连载列表失败" },
      { status: 500 },
    );
  }
}

/** POST /api/series — 创建/同步连载 */
export async function POST(request: NextRequest) {
  try {
    const parsedBody = await parseJsonObject(request);
    if ("error" in parsedBody) return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    if (!isJsonObject(parsedBody.body.series)) {
      return NextResponse.json({ error: "series 必须是 JSON 对象" }, { status: 400 });
    }
    const series = parsedBody.body.series as unknown as Series;

    if (!series?.id) {
      return NextResponse.json(
        { error: "缺少 series.id" },
        { status: 400 },
      );
    }
    const validationError = validateSeriesSnapshot(series as unknown as Record<string, unknown>);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    upsertSeries(series);

    return NextResponse.json({ success: true, id: series.id });
  } catch (error) {
    console.error("[API /series POST]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "保存连载失败" },
      { status: 500 },
    );
  }
}
