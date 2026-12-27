import { expect, test } from "@playwright/test";

test.describe("ComicPedia production smoke", () => {
  test("renders the workspace shell and exposes readiness probes", async ({ page, request }) => {
    const health = await request.get("/api/health");
    expect(health.ok()).toBeTruthy();
    expect((await health.json()).status).toBe("ok");

    const ready = await request.get("/api/ready");
    expect(ready.ok()).toBeTruthy();
    expect((await ready.json()).status).toBe("ready");

    await page.goto("/");
    await expect(page).toHaveTitle(/ComicPedia/);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("link", { name: /开始创作/ }).first()).toBeVisible();

    await page.getByRole("link", { name: "作品" }).first().click();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(page.getByRole("main")).toBeVisible();
  });

  test("returns a usable not-found page", async ({ page }) => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("找不到这个页面")).toBeVisible();
    await expect(page.getByRole("link", { name: /返回/ })).toBeVisible();
  });
});
