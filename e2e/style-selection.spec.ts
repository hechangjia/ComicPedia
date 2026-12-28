import { expect, test } from "@playwright/test";

/**
 * Browser-level coverage for style selection. The test only uses the disposable
 * Playwright server configured by playwright.config.ts.
 */
test.describe("style selection in creation flow", () => {
  test("switches between single, supporting and contrast modes without losing the primary style", async ({ page }) => {
    await page.goto("/create?mode=poetry");
    await expect(page.getByText("主画面风格")).toBeVisible();
    await page.getByRole("button", { name: "对比搭配" }).click();
    await expect(page.getByRole("button", { name: "对比搭配" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "单风格" }).click();
    await expect(page.getByRole("button", { name: "单风格" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /水墨风格/ }).first()).toHaveAttribute("aria-pressed", "true");
  });
});

test("restores a saved draft and clears the companion back to single mode", async ({ page }) => {
  await page.goto("/create?mode=poetry");
  await page.getByRole("button", { name: /水墨风格/ }).first().click();
  await page.getByRole("button", { name: "辅助搭配" }).click();
  await page.getByRole("button", { name: /水彩风格/ }).last().click();
  await expect(page.getByRole("button", { name: /水墨风格/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水彩风格/ }).last()).toHaveAttribute("aria-pressed", "true");
  await page.getByPlaceholder("输入完整诗词或小说片段...").fill("床前明月光");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("comicpedia_draft_poetry") ?? "{}").companionStyle)).toBe("watercolor");
  await page.reload();
  await expect(page.getByRole("button", { name: /水墨风格/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水彩风格/ }).last()).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /水彩风格/ }).first().click();
  await expect(page.getByRole("button", { name: /水彩风格/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水墨风格/ }).last()).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("comicpedia_draft_poetry") ?? "{}"))).toMatchObject({
    style: "watercolor", companionStyle: "inkwash", stylePairingMode: "supporting", inputText: "床前明月光",
  });
  await page.reload();
  await expect(page.getByRole("button", { name: /水彩风格/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水墨风格/ }).last()).toHaveAttribute("aria-pressed", "true");
  await page.getByPlaceholder("自定义", { exact: true }).fill("1");
  await page.getByRole("button", { name: "对比搭配" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "对比搭配" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByPlaceholder("自定义", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "不搭配" }).click();
  await expect(page.getByRole("button", { name: "单风格" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水墨风格/ }).last()).toHaveAttribute("aria-pressed", "false");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("comicpedia_draft_poetry") ?? "{}"));
  expect(saved).toMatchObject({ style: "watercolor", stylePairingMode: "single", inputText: "床前明月光", customPanelCount: "1" });
  expect(saved).not.toHaveProperty("companionStyle");
  await page.reload();
  await expect(page.getByRole("button", { name: "单风格" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByPlaceholder("输入完整诗词或小说片段...")).toHaveValue("床前明月光");
});

test("applies the saved series style pair after the series loads", async ({ page }) => {
  await page.goto("/series");
  await page.getByRole("button", { name: "新建连载", exact: true }).click();
  const title = "风格加载连载-" + Date.now();
  await page.getByLabel("系列标题").fill(title);
  await page.getByLabel("内容类型").selectOption("novel");
  await page.getByRole("button", { name: "传统艺术", exact: true }).click();
  await page.getByRole("button", { name: /连环画/ }).click();
  await page.getByRole("button", { name: "辅助搭配", exact: true }).click();
  await page.getByRole("button", { name: /水墨风格/ }).last().click();
  await page.getByRole("button", { name: "创建", exact: true }).click();
  const seriesCard = page.getByRole("heading", { name: title, exact: true });
  await expect(seriesCard).toBeVisible();
  await page.getByRole("link", { name: /新建第 1 集/ }).click();
  await expect(page).toHaveURL(/\/create\?mode=novel&series=/);
  await expect(page.getByRole("button", { name: /连环画/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /水墨风格/ }).last()).toHaveAttribute("aria-pressed", "true");

  await page.getByPlaceholder(/粘贴小说中的精彩片段/).fill("新一集的开头。");
  await page.getByRole("button", { name: "对比搭配", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "对比搭配", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByPlaceholder(/粘贴小说中的精彩片段/)).toHaveValue("新一集的开头。");
  const id = new URL(page.url()).searchParams.get("series");
  const series = await page.request.get(`/api/series/${id}`);
  expect(await series.json()).toMatchObject({
    style: "lianhuanhua", companionStyle: "inkwash", stylePairingMode: "supporting",
  });
});

test("applies an explicit template ahead of a draft and keeps it within its own content type", async ({ page }) => {
  await page.goto("/create?mode=novel");
  await page.getByRole("button", { name: /水彩风格/ }).first().click();
  await page.getByText("需要灵感？从模板或推荐主题开始").click();
  await page.getByRole("button", { name: /从模板开始/ }).click();
  await page.getByText("古历史·长安风云", { exact: true }).click();
  await expect(page.getByPlaceholder(/粘贴小说中的精彩片段/)).toHaveValue(/唐代长安城/);
  const primary = page.getByRole("group", { name: "选择主画风" });
  const companion = page.getByRole("group", { name: "选择第二种画风" });
  await expect(primary.getByRole("button", { name: /水墨风格/ })).toHaveAttribute("aria-pressed", "true");
  await expect(companion.getByRole("button", { name: /连环画/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "诗词漫画", exact: true }).click();
  await expect(page.getByPlaceholder("输入完整诗词或小说片段...")).toHaveValue("");
  await expect(page.getByRole("button", { name: "单风格" })).toHaveAttribute("aria-pressed", "true");
});
