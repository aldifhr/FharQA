import { expect, test } from "@playwright/test";

test.describe("Environments", () => {
  test("renders the environment manager", async ({ page }) => {
    await page.goto("/environments");
    await expect(page.getByTestId("page-environments")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Environments", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Manage reusable variables and secrets for tests."),
    ).toBeVisible();
  });

  test("opens the environment editor", async ({ page }) => {
    await page.goto("/environments");
    await page.getByRole("button", { name: "New environment" }).click();
    await expect(
      page.getByRole("heading", { name: "New environment" }),
    ).toBeVisible();
    await expect(page.getByLabel("Name")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save environment" }),
    ).toBeVisible();
  });
});
