import { chromium } from "@playwright/test";

const out = process.argv[2] ?? "shot";
const width = Number(process.argv[3] ?? 1440);
const height = Number(process.argv[4] ?? 900);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

const links = await page.$$eval("a[href*='/session/']", (nodes) =>
  nodes.map((n) => ({ href: n.getAttribute("href"), text: n.textContent?.trim() })),
);
console.log("session links:", JSON.stringify(links, null, 2));

// Prefer the saucedemo session with the most content.
const target = links.find((l) => /saucedemo/i.test(l.text ?? "")) ?? links[0];
if (!target) {
  console.log("no session links found");
  await page.screenshot({ path: `${out}-home.png`, fullPage: false });
} else {
  await page.goto(`http://127.0.0.1:5173${target.href}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}-session.png`, fullPage: false });
  await page.screenshot({ path: `${out}-session-full.png`, fullPage: true });
  console.log("opened", target.href, "title:", await page.title());
  const text = await page.locator("[data-testid='page-workspace']").innerText().catch(() => "");
  console.log("workspace text length", text.length);
  console.log(text.slice(0, 1200));
}
await browser.close();
