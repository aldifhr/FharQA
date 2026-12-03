import { expect, test } from "@playwright/test";

test.describe("Analytics", () => {
  test("renders quality metrics", async ({ page }) => {
    await page.goto("/analytics");
    await expect(page.getByTestId("page-analytics")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Analytics", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Daily outcomes", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Date range" })).toBeVisible();
  });

  test("date range switches the reported window", async ({ page }) => {
    await page.goto("/analytics");
    const range = page.getByRole("group", { name: "Date range" });
    await range.getByRole("button", { name: "7d", exact: true }).click();
    await expect(
      range.getByRole("button", { name: "7d", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("last 7 days")).toBeVisible();
  });

  test("sidebar links to analytics", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Analytics", exact: true })
      .click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByTestId("page-analytics")).toBeVisible();
  });
});
