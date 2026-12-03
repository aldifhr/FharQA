import { expect, test } from "@playwright/test";

test.describe("Test cases", () => {
  test("renders the global test case workspace", async ({ page }) => {
    await page.goto("/test-cases");
    await expect(page.getByTestId("page-test-cases")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Test cases", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Search test cases", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Filter by status", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Filter by session", exact: true }),
    ).toBeVisible();
  });

  test("sidebar links to test cases", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Test cases", exact: true })
      .click();
    await expect(page).toHaveURL(/\/test-cases$/);
    await expect(page.getByTestId("page-test-cases")).toBeVisible();
  });

  test("filters narrow the case list", async ({ page }) => {
    await page.goto("/test-cases");
    await page
      .getByRole("combobox", { name: "Filter by status", exact: true })
      .selectOption("draft");
    await expect(
      page.getByRole("combobox", { name: "Filter by status", exact: true }),
    ).toHaveValue("draft");

    await page
      .getByRole("textbox", { name: "Search test cases", exact: true })
      .fill("no-such-test-case");
    await expect(
      page.getByRole("heading", { name: "No test cases match", exact: true }),
    ).toBeVisible();
  });
});
