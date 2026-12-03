import { expect, test } from "@playwright/test";

test.describe("runner live view API", () => {
  test("unknown execution lists no live sessions", async ({ request }) => {
    const response = await request.get("/api/live/unknown-execution");
    expect(response.ok()).toBeTruthy();

    const body = (await response.json()) as { sessions?: unknown[] };
    expect(body.sessions).toEqual([]);
  });

  test("unknown goal returns 204 for the frame", async ({ request }) => {
    const response = await request.get(
      "/api/live/unknown-execution/unknown-goal/frame",
    );
    expect(response.status()).toBe(204);
    expect(response.headers()["cache-control"]).toContain("no-store");
  });

  test("live page renders the frame container", async ({ request }) => {
    const response = await request.get(
      "/live/unknown-execution/unknown-goal",
    );
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["content-type"]).toContain("text/html");
    expect(await response.text()).toContain('id="frame"');
  });
});
