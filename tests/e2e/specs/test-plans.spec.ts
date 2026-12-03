import { expect, test } from "@playwright/test";

test.describe("Test plans", () => {
  test("renders the test plan workspace", async ({ page }) => {
    await page.goto("/test-plans");
    await expect(page.getByTestId("page-test-plans")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Test plans", exact: true }),
    ).toBeVisible();
  });

  test("sidebar links to test plans", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Test plans", exact: true })
      .click();
    await expect(page).toHaveURL(/\/test-plans$/);
    await expect(page.getByTestId("page-test-plans")).toBeVisible();
  });

  test("creates and deletes a plan", async ({ page }) => {
    await page.goto("/test-plans");
    const create = page.getByRole("button", { name: "New test plan" }).first();
    test.skip(
      (await create.count()) === 0,
      "Needs an active project to create a plan",
    );

    const name = `E2E plan ${Date.now()}`;
    await create.click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Create plan" }).click();

    await expect(page).toHaveURL(/\/test-plans\/[^/]+$/);
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    page.on("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/test-plans$/);
    await expect(
      page.getByRole("link", { name, exact: true }).filter({ hasText: name }),
    ).toHaveCount(0);
  });
});
