import { describe, expect, it } from "vitest";
import { parseJsonObject } from "@/lib/server/requestValidation";

describe("parseJsonObject", () => {
  it("parses object payloads", async () => {
    const result = await parseJsonObject(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ action: "pause" }),
      headers: { "content-type": "application/json" },
    }));

    expect(result).toEqual({ body: { action: "pause" } });
  });

  it("returns a client error for malformed JSON", async () => {
    const result = await parseJsonObject({
      json: async () => { throw new Error("invalid"); },
    } as unknown as Request);

    expect(result).toEqual({ error: "请求体不是有效 JSON" });
  });

  it.each([null, [], "text", 42])("rejects non-object JSON payload %j", async (value) => {
    const result = await parseJsonObject(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify(value),
      headers: { "content-type": "application/json" },
    }));

    expect(result).toEqual({ error: "请求体必须是 JSON 对象" });
  });
});
