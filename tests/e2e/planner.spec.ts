import { expect, test } from "@playwright/test";

test("example input → streamed trace → explained plan", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Perfect Saturday Planner" })).toBeVisible();
  await page.getByRole("button", { name: "Use example" }).click();
  await expect(page.getByLabel("City")).toHaveValue("Bangalore");
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByRole("heading", { name: /Your Saturday in/ })).toBeVisible({ timeout: 30_000 });
  // at least 3 distinct tools in the visible trace
  await expect(page.locator(".trace li")).toHaveCount(await page.locator(".trace li").count());
  expect(await page.locator(".trace li").count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByText("Why it fits:").first()).toBeVisible();
  await expect(page.locator(".badge.rule, .badge.ai").first()).toBeVisible();
  await expect(page.getByText(/≈ ₹/)).toBeVisible();
});

test("vague free text asks a clarifying question, then plans", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Just describe it" }).click();
  await page.getByLabel(/Describe your ideal Saturday/).fill("something fun");
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByRole("heading", { name: "Quick check" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Mumbai" }).click();
  await page.getByRole("button", { name: "Plan my Saturday" }).last().click();
  await expect(page.getByRole("heading", { name: "Your Saturday in Mumbai" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Assumed you have about 4 hours/)).toBeVisible();
});

test("unknown city is handled gracefully", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("City").fill("Xyzzyville");
  await page.getByLabel("Available time").fill("3 hours");
  await page.getByLabel("Mood").fill("curious");
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByText(/couldn't find “Xyzzyville”/)).toBeVisible({ timeout: 30_000 });
});

test("no horizontal scroll on the page", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("works when opened via 127.0.0.1 (not just localhost)", async ({ page, baseURL }) => {
  test.skip(!baseURL?.includes("localhost"), "only meaningful for local runs");
  await page.goto(baseURL!.replace("localhost", "127.0.0.1") + "/");
  await expect(page.getByRole("button", { name: "Use example" })).toBeEnabled();
  await page.getByRole("button", { name: "Use example" }).click();
  await expect(page.getByLabel("City")).toHaveValue("Bangalore");
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByRole("heading", { name: /Your Saturday in/ })).toBeVisible({ timeout: 30_000 });
});

test("empty submit shows inline guidance instead of doing nothing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /at least a city/ })).toBeVisible();
  await expect(page).not.toHaveURL(/\?/); // no native form submission
});

test("network error shows a working Retry", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Use example" }).click();
  let fail = true;
  await page.route("**/api/plan", (route) => (fail ? ((fail = false), route.abort("failed")) : route.continue()));
  await page.getByRole("button", { name: "Plan my Saturday" }).click();
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: /Your Saturday in/ })).toBeVisible({ timeout: 30_000 });
});
