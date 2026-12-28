import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const saveImageFileAsyncMock = vi.fn();
const registerImageMock = vi.fn();

vi.mock("@/lib/server/imageStorage", () => ({
  saveImageFileAsync: saveImageFileAsyncMock,
}));

vi.mock("@/lib/server/db", () => ({
  registerImage: registerImageMock,
}));

describe("/api/save-image POST", () => {
  beforeEach(() => {
    saveImageFileAsyncMock.mockReset();
    registerImageMock.mockReset();
  });

  it("stores panel images under data/images and returns canonical refs", async () => {
    saveImageFileAsyncMock.mockResolvedValue({
      filePath: "data/images/task-1/task-1_panel0_cur.png",
      size: 123,
    });

    const { POST } = await import("@/app/api/save-image/route");
    const request = new NextRequest("http://localhost:3000/api/save-image", {
      method: "POST",
      body: JSON.stringify({
        taskId: "task-1",
        panelIndex: 0,
        base64Data: "data:image/png;base64,abc",
        title: "Task 1",
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    const key = saveImageFileAsyncMock.mock.calls[0][0] as string;
    expect(key).toMatch(/^task-1_panel0_rev_[\da-f-]+$/);
    expect(saveImageFileAsyncMock).toHaveBeenCalledWith(key, "data:image/png;base64,abc");
    expect(registerImageMock).toHaveBeenCalledWith(
      key,
      "data/images/task-1/task-1_panel0_cur.png",
      123,
    );
    expect(body).toEqual({
      success: true,
      ref: `file://${key}`,
      url: `/api/images/${key}`,
      key,
      size: 123,
    });
    expect(body).not.toHaveProperty("path");
    expect(body).not.toHaveProperty("absolutePath");
    expect(body).not.toHaveProperty("dirName");
  });

  it("stores reference images under the canonical image registry too", async () => {
    saveImageFileAsyncMock.mockResolvedValue({
      filePath: "data/images/task-1/task-1_ref0.png",
      size: 55,
    });

    const { POST } = await import("@/app/api/save-image/route");
    const request = new NextRequest("http://localhost:3000/api/save-image", {
      method: "POST",
      body: JSON.stringify({
        taskId: "task-1",
        refIndex: 0,
        type: "reference",
        base64Data: "data:image/png;base64,ref",
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    const key = saveImageFileAsyncMock.mock.calls[0][0] as string;
    expect(key).toMatch(/^task-1_ref0_rev_[\da-f-]+$/);
    expect(saveImageFileAsyncMock).toHaveBeenCalledWith(key, "data:image/png;base64,ref");
    expect(registerImageMock).toHaveBeenCalledWith(
      key,
      "data/images/task-1/task-1_ref0.png",
      55,
    );
    expect(body).toEqual({
      success: true,
      ref: `file://${key}`,
      url: `/api/images/${key}`,
      key,
      size: 55,
    });
  });

  it("sanitizes unsafe taskId in reference key construction", async () => {
    saveImageFileAsyncMock.mockResolvedValue({
      filePath: "data/images/A_B/A_B_ref0.png",
      size: 77,
    });

    const { POST } = await import("@/app/api/save-image/route");
    const request = new NextRequest("http://localhost:3000/api/save-image", {
      method: "POST",
      body: JSON.stringify({
        taskId: "A/B",
        refIndex: 0,
        type: "reference",
        base64Data: "data:image/png;base64,unsafe",
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    const key = saveImageFileAsyncMock.mock.calls[0][0] as string;
    expect(key).toMatch(/^A_B_ref0_rev_[\da-f-]+$/);
    expect(saveImageFileAsyncMock).toHaveBeenCalledWith(key, "data:image/png;base64,unsafe");
    expect(registerImageMock).toHaveBeenCalledWith(
      key,
      "data/images/A_B/A_B_ref0.png",
      77,
    );
    expect(body).toEqual({
      success: true,
      ref: `file://${key}`,
      url: `/api/images/${key}`,
      key,
      size: 77,
    });
  });

  it("keeps successive panel saves addressable by distinct keys", async () => {
    saveImageFileAsyncMock
      .mockResolvedValueOnce({ filePath: "data/images/task-1/task-1_panel0_v1.png", size: 10 })
      .mockResolvedValueOnce({ filePath: "data/images/task-1/task-1_panel0_v2.png", size: 20 });
    const { POST } = await import("@/app/api/save-image/route");
    const makeRequest = (base64Data: string) => new NextRequest("http://localhost:3000/api/save-image", {
      method: "POST",
      body: JSON.stringify({ taskId: "task-1", panelIndex: 0, base64Data }),
    });

    const first = await POST(makeRequest("data:image/png;base64,one"));
    const second = await POST(makeRequest("data:image/png;base64,two"));
    const firstBody = await first.json();
    const secondBody = await second.json();

    expect(firstBody.key).not.toBe(secondBody.key);
    expect(firstBody.url).not.toBe(secondBody.url);
    expect(registerImageMock).toHaveBeenCalledTimes(2);
  });
});
