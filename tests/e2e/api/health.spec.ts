import { expect, test } from "@playwright/test";

test.describe("runner API", () => {
  test("health endpoint reports the runner", async ({ request }) => {
    const response = await request.get("/health");
    expect(response.ok()).toBeTruthy();

    const body = (await response.json()) as {
      ok?: boolean;
      service?: string;
      version?: string;
    };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("fharqa-runner");
    expect(body.version).toBeTruthy();
  });

  test("artifacts root is browsable", async ({ request }) => {
    const response = await request.get("/artifacts/");
    expect(response.ok()).toBeTruthy();
    expect(await response.text()).toContain("fharQA artifacts");
  });
});
