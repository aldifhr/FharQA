import { expect, test } from "@playwright/test";

test.describe("Workspace", () => {
  test("connect tools page offers GitHub", async ({ page }) => {
    await page.goto("/tools");
    await expect(
      page.getByRole("tab", { name: "Tools", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("page-tools")).toBeVisible();
    const github = page.getByTestId("tool-github");
    await expect(github).toBeVisible();
    await expect(github.getByRole("heading", { name: "GitHub" })).toBeVisible();
    await expect(
      github.getByRole("button", { name: /^(Connect with GitHub|Reconnect)$/ }),
    ).toBeVisible();
  });

  test("workspace header switches project", async ({ page }) => {
    await page.goto("/");
    const trigger = page.getByRole("button", { name: /Switch project/ });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const group = page.getByRole("group", { name: "Projects" });
    await expect(group).toBeVisible();

    const options = group.locator("[data-project-option]");
    const count = await options.count();
    test.skip(count < 2, "Needs at least two projects to switch between");

    const target = options.nth(count - 1);
    const name = await target.getAttribute("aria-label");
    if (!name) throw new Error("Project option missing name");
    await target.click();
    await expect(
      page.getByRole("button", {
        name: `Switch project, current ${name}`,
      }),
    ).toBeVisible();
  });

  test("new project picks a folder and detects fields", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "New project" }).click();
    await expect(
      page.getByRole("heading", { name: "New project" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Choose folder" }).click();
    await page.getByRole("button", { name: "fharQA repo" }).click();
    await page.getByRole("button", { name: "Use this folder" }).click();
    await expect(page.locator('input[name="name"]')).toHaveValue("fharqa");
  });

  test("sidebar navigation works", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation");
    await nav.getByRole("link", { name: "Environments", exact: true }).click();
    await expect(page).toHaveURL(/\/environments$/);
  });
});
