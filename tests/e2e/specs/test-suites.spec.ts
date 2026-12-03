import { expect, test } from "@playwright/test";

test.describe("Test suites", () => {
  test("renders the suite manager", async ({ page }) => {
    await page.goto("/test-suites");
    await expect(page.getByTestId("page-test-suites")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Test suites", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Group approved test cases across sessions and run them together.",
      ),
    ).toBeVisible();
  });

  test("opens the suite editor", async ({ page }) => {
    await page.goto("/test-suites");
    const newSuite = page.getByRole("button", { name: "New suite" });
    test.skip(
      !(await newSuite.isVisible()),
      "Needs a selected project to create a suite",
    );

    await newSuite.click();
    await expect(
      page.getByRole("heading", { name: "New test suite" }),
    ).toBeVisible();
    await expect(page.getByLabel("Name")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create suite" }),
    ).toBeVisible();
  });
});
