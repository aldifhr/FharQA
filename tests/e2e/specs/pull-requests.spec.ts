import { expect, test } from "@playwright/test";

test.describe("Pull requests", () => {
  test("renders the pull request workspace", async ({ page }) => {
    await page.goto("/pull-requests");
    await expect(page.getByTestId("page-pull-requests")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Pull requests", exact: true }),
    ).toBeVisible();
  });

  test("sidebar links to pull requests", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Pull requests", exact: true })
      .click();
    await expect(page).toHaveURL(/\/pull-requests$/);
    await expect(page.getByTestId("page-pull-requests")).toBeVisible();
  });
});
