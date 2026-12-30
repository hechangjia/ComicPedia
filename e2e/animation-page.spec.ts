import { expect, test } from "@playwright/test";

const STYLES = [
  "flat", "anime", "cartoon", "chibi", "manga", "realistic", "watercolor", "sketch", "inkwash",
  "pixel", "infographic", "banana", "lianhuanhua", "gongbi", "woodcut", "paperCut", "noir", "storybook",
];

test.describe("AnimationPedia style lab", () => {
  test("exposes all 18 style samples and switches the animation workbench", async ({ page, request }) => {
    await page.goto("/animation");
    await expect(page.getByRole("heading", { name: "18 种画风都能直接做成动画" })).toBeVisible();
    const gallery = page.getByRole("list", { name: "18 种画风样本" });
    await expect(gallery.getByRole("button")).toHaveCount(18);
    await expect(page.getByText("当前：水墨风格")).toBeVisible();

    for (const style of STYLES) {
      const response = await request.get(`/animation/styles/${style}/1.webp`);
      expect(response.status(), style).toBe(200);
      expect(response.headers()["content-type"], style).toContain("image/webp");
    }

    await gallery.getByRole("button", { name: /手绘信息图画风样本/ }).click();
    await expect(page.getByText("当前：手绘信息图")).toBeVisible();
    await expect(page.getByRole("region", { name: "AnimationPedia", exact: true })).toBeVisible();
  });
});
