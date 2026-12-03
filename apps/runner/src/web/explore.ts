import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";
import type {
  WebPageObservation,
  WebScope,
} from "../types";
import {
  createWebContext,
  isAllowedUrl,
  performLogin,
  resolveUrl,
  scrubCredentials,
  type WebAuthJob,
} from "./auth";

export interface ExplorationJob extends WebAuthJob {
  kind: "exploreWeb";
  explorationId: string;
  testId: string;
  testName: string;
  artifactKey: string;
}

export interface ExplorationProgress {
  pages: WebPageObservation[];
  progress: { explored: number; queued: number; total: number };
  limitations: string[];
  authRequired: boolean;
  loginSucceeded?: boolean;
  sitemapUsed: boolean;
}

export interface ExplorationSink {
  log: (line: string) => void;
  progress: (update: ExplorationProgress) => Promise<void>;
}

interface QueueItem {
  url: string;
  depth: number;
}


function normalizeUrl(value: string, baseUrl: string): string | null {
  try {
    const url = new URL(value, baseUrl);
    if (!/^https?:$/.test(url.protocol)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function keyOf(value: string): string {
  const url = new URL(value);
  return `${url.hostname}${url.pathname.replace(/\/$/, "") || "/"}${url.search}`;
}

function matchesExclusion(url: string, exclusions: string[]): boolean {
  const lower = url.toLowerCase();
  return exclusions.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (!rule) return false;
    if (rule.includes("*")) {
      const pattern = new RegExp(
        `^${rule
          .split("*")
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*")}$`,
      );
      return pattern.test(lower);
    }
    return lower.includes(rule);
  });
}

function sitemapUrls(xml: string): string[] {
  const urls: string[] = [];
  const pattern = /<loc[^>]*>([\s\S]*?)<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) && urls.length < 200) {
    const value = match[1]
      .trim()
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">");
    if (value) urls.push(value);
  }
  return urls;
}

interface ExtractedPageData {
  headings: string[];
  links: Array<{ text: string; href: string }>;
  navLinks: Array<{ name: string; selector: string }>;
  buttons: string[];
  inputs: Array<{
    label: string;
    type: string;
    name: string;
    required: boolean;
    placeholder?: string;
  }>;
  forms: Array<{
    action: string;
    method: string;
    fields: number;
    submitLabel?: string;
  }>;
}

// String-form evaluate keeps the callback out of the tsx/esbuild transform.
// Function arguments would otherwise reference esbuild helpers (__name) that
// do not exist in the page context.
const EXTRACT_PAGE_SOURCE = `(() => {
  const clean = (value) => (value == null ? "" : String(value)).replace(/\\s+/g, " ").trim();
  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
    .map((element) => clean(element.textContent))
    .filter(Boolean)
    .slice(0, 8);
  const links = Array.from(document.querySelectorAll("a[href]"))
    .map((anchor) => ({
      text: clean(anchor.innerText || anchor.getAttribute("aria-label")),
      href: anchor.href,
    }))
    .filter((link) => link.href && /^https?:/.test(link.href))
    .slice(0, 60);
  const buttons = Array.from(
    document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]'),
  )
    .map((element) =>
      clean(element.textContent || element.value || element.getAttribute("aria-label")),
    )
    .filter(Boolean)
    .slice(0, 40);
  const inputs = Array.from(document.querySelectorAll("input, textarea, select"))
    .map((field) => {
      const labelElement = field.labels && field.labels[0];
      return {
        label: clean(
          (labelElement && labelElement.innerText) ||
            field.getAttribute("aria-label") ||
            field.getAttribute("placeholder") ||
            field.name,
        ),
        type: field.type || field.tagName.toLowerCase(),
        name: field.name || "",
        required: field.required || field.getAttribute("aria-required") === "true",
        placeholder: field.placeholder || undefined,
      };
    })
    .slice(0, 80);
  const forms = Array.from(document.querySelectorAll("form"))
    .map((form) => {
      const submit = form.querySelector('button[type="submit"], input[type="submit"], button');
      return {
        action: form.action || "",
        method: (form.method || "get").toUpperCase(),
        fields: form.querySelectorAll("input, textarea, select").length,
        submitLabel: clean(submit && submit.textContent) || undefined,
      };
    })
    .slice(0, 20);
  // Routes hidden behind a hash link or a JS handler never reach the crawl
  // queue. Keep the safe, visible ones so exploration can click through them.
  const unsafeNav = /logout|sign out|log out|reset|delete|remove|place order|checkout|pay|purchase|finish|submit|save|confirm|add to cart|buy now|wishlist|cancel/i;
  const here = location.href.split("#")[0];
  const seenNav = {};
  const navLinks = [];
  for (const anchor of Array.from(document.querySelectorAll("a"))) {
    if (!(anchor.offsetWidth || anchor.offsetHeight || anchor.getClientRects().length)) continue;
    const name = clean(anchor.getAttribute("aria-label") || anchor.innerText);
    if (!name || unsafeNav.test(name)) continue;
    const rawHref = anchor.getAttribute("href") || "";
    const absolute = anchor.href ? anchor.href.split("#")[0] : "";
    const samePath = !rawHref || rawHref === "#" || absolute === here;
    if (!samePath) continue;
    if (/^https?:/.test(rawHref) && rawHref.split("#")[0] !== here) continue;
    const testId = anchor.getAttribute("data-test") || anchor.getAttribute("data-testid") || "";
    const attr = anchor.getAttribute("data-test") ? "data-test" : "data-testid";
    const key = testId || name;
    if (seenNav[key]) continue;
    seenNav[key] = true;
    navLinks.push({
      name,
      selector: testId ? "[" + attr + "=" + JSON.stringify(testId) + "]" : "",
    });
    if (navLinks.length >= 8) break;
  }
  return { headings, links, navLinks, buttons, inputs, forms };
})()`;

async function extractPageData(page: Page): Promise<ExtractedPageData> {
  return (await page.evaluate(EXTRACT_PAGE_SOURCE)) as ExtractedPageData;
}

export async function runExploration(
  job: ExplorationJob,
  options: { artifactsDir: string; sink: ExplorationSink },
): Promise<{
  pages: WebPageObservation[];
  limitations: string[];
  authRequired: boolean;
  loginSucceeded?: boolean;
  sitemapUsed: boolean;
}> {
  const scope: WebScope = job.scope;
  const pages: WebPageObservation[] = [];
  const limitations: string[] = [];
  const artifactDir = path.join(options.artifactsDir, job.artifactKey);
  const shotDir = path.join(artifactDir, "screenshots");
  await mkdir(shotDir, { recursive: true });

  const queue: QueueItem[] = [];
  const seen = new Set<string>();
  // Query-string variants of one pathname (/item?id=0, ?id=1, …) are the same
  // template and would eat the whole page budget before breadth is covered.
  const perPath = new Map<string, number>();
  const PATH_VARIANT_LIMIT = 2;
  const push = (value: string, depth: number) => {
    const normalized = normalizeUrl(value, job.baseUrl);
    if (!normalized) return;
    if (!isAllowedUrl(normalized, scope)) return;
    if (matchesExclusion(normalized, scope.exclusions)) return;
    if (seen.has(keyOf(normalized))) return;
    const parsed = new URL(normalized);
    const pathKey = `${parsed.origin}${parsed.pathname}`;
    if (parsed.search) {
      const used = perPath.get(pathKey) ?? 0;
      if (used >= PATH_VARIANT_LIMIT) return;
      perPath.set(pathKey, used + 1);
    }
    seen.add(keyOf(normalized));
    queue.push({ url: normalized, depth });
  };

  push(job.baseUrl, 0);
  if (scope.mode === "specific_pages" || scope.mode === "url_list") {
    for (const entry of scope.urls) push(entry, 0);
  }

  let sitemapUsed = false;
  const browser = await chromium.launch({ headless: true });
  const context = await createWebContext(browser, job);
  let loginSucceeded: boolean | undefined;
  let authRequired = job.authType !== "none";
  // Apps that keep the session in sessionStorage (SauceDemo, many SPAs) lose
  // it in a new tab. Reuse the tab that logged in for the first crawl page.
  let authenticatedPage: Page | null = null;

  try {
    if (job.authType !== "none") {
      const login = await performLogin(context, job, options.sink.log);
      loginSucceeded = login.succeeded;
      authRequired = true;
      if (login.limitation) limitations.push(login.limitation);
      if (!login.succeeded) {
        limitations.push(
          "Authenticated pages may be incomplete because the login flow did not complete.",
        );
      }
      if (login.succeeded) {
        authenticatedPage = login.page;
      } else {
        await login.page.close().catch(() => undefined);
      }
    } else {
      options.sink.log("No authentication is configured; exploring the public website.");
    }

    if (authenticatedPage) {
      // Start on the page login landed on, on its own origin: an app that
      // redirects to another origin (saucedemo.com → www.saucedemo.com) keeps
      // sessionStorage per origin, so the pre-login base URL looks anonymous.
      const landing = authenticatedPage.url();
      const first = queue[0]?.url;
      if (first && keyOf(first) !== keyOf(landing)) {
        const before = queue.length;
        push(landing, 0);
        if (queue.length > before) queue.shift();
      }
    }

    if (scope.mode === "sitemap") {
      const sitemapUrl = normalizeUrl(
        scope.sitemapUrl || new URL("/sitemap.xml", job.baseUrl).toString(),
        job.baseUrl,
      );
      if (!sitemapUrl || !isAllowedUrl(sitemapUrl, scope)) {
        limitations.push("The sitemap URL is outside the allowed domain and was not fetched.");
      } else {
        try {
          const response = await context.request.get(sitemapUrl, {
            timeout: Math.min(scope.sessionTimeoutSec * 1000, 30_000),
          });
          if (!response.ok()) {
            limitations.push(`Sitemap returned HTTP ${response.status()}.`);
          } else {
            const urls = sitemapUrls(await response.text());
            let added = 0;
            for (const entry of urls) {
              const before = queue.length;
              push(entry, 0);
              if (queue.length > before) added += 1;
              if (added >= scope.maxPages * 2) break;
            }
            sitemapUsed = true;
            limitations.push(
              `Sitemap contained ${urls.length} URL(s); ${added} in-domain URL(s) were queued.`,
            );
          }
        } catch (error) {
          limitations.push(
            `Sitemap could not be read: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    let pageIndex = 0;
    while (queue.length > 0 && pages.length < scope.maxPages) {
      const item = queue.shift();
      if (!item) break;
      pageIndex += 1;
      const page = authenticatedPage ?? (await context.newPage());
      authenticatedPage = null;
      const consoleErrors: string[] = [];
      const networkFailures: string[] = [];
      const onConsole = (message: { type: () => string; text: () => string }) => {
        if (message.type() === "error") {
          const text = message.text();
          if (consoleErrors.length < 20) consoleErrors.push(text);
        }
      };
      const onFailed = (request: { url: () => string; failure: () => { errorText?: string } | null }) => {
        if (networkFailures.length < 20) {
          networkFailures.push(
            `${request.url()} ${request.failure()?.errorText ?? "failed"}`,
          );
        }
      };
      page.on("console", onConsole as never);
      page.on("requestfailed", onFailed as never);

      options.sink.log(`Exploring ${item.url} (depth ${item.depth})`);
      let status = 0;
      let title = "";
      let note: string | undefined;
      let accessible = true;
      try {
        const response = await page.goto(item.url, {
          waitUntil: "domcontentloaded",
          timeout: Math.min(scope.sessionTimeoutSec * 1000, 45_000),
        });
        status = response?.status() ?? 0;
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
        await page.waitForTimeout(250);
        title = (await page.title()).trim();

        const finalUrl = page.url();
        if (!isAllowedUrl(finalUrl, scope)) {
          accessible = false;
          note = `Redirected outside the allowed domain to ${finalUrl}.`;
          limitations.push(`${item.url} redirected outside the allowed domain.`);
        } else if (status === 401 || status === 403) {
          accessible = false;
          authRequired = true;
          note = `Authentication or authorization required (HTTP ${status}).`;
          if (!limitations.includes("Some pages require authentication.")) {
            limitations.push("Some pages require authentication.");
          }
        } else if (status >= 500) {
          accessible = false;
          note = `Server error HTTP ${status}.`;
        } else if (status >= 400) {
          // Static hosts and CDNs return 404 for client-side routes even though
          // the app renders them (SauceDemo /inventory.html). Keep the page and
          // let the observed controls decide whether it is useful.
          note = `HTTP ${status} on a client-side route; the page still rendered.`;
          if (!limitations.includes("Some client-side routes returned HTTP 4xx.")) {
            limitations.push("Some client-side routes returned HTTP 4xx.");
          }
        }

        const bodyText = await page.locator("body").innerText().catch(() => "");
        if (/captcha|recaptcha|turnstile|verify you are human/i.test(bodyText)) {
          limitations.push(`A CAPTCHA was detected on ${item.url}; it was not bypassed.`);
        }
        if (/otp|one[- ]time|two[- ]factor|2fa|verification code/i.test(bodyText)) {
          limitations.push(`An MFA/OTP challenge was detected on ${item.url}; it was not bypassed.`);
        }

        const data = accessible
          ? await extractPageData(page)
          : { headings: [], links: [], navLinks: [], buttons: [], inputs: [], forms: [] };
        const inputs = data.inputs;
        if (inputs.some((input) => input.type === "password")) {
          authRequired = true;
        }

        let screenshot: string | undefined;
        if (accessible) {
          await scrubCredentials(page, job.credentials);
          const file = `page-${String(pageIndex).padStart(3, "0")}.png`;
          await page
            .screenshot({ path: path.join(shotDir, file), fullPage: true })
            .catch(() => undefined);
          screenshot = `${job.artifactKey}/screenshots/${file}`;
        }

        const links = data.links.map((link) => ({
          text: link.text.slice(0, 160),
          href: link.href,
          external: !isAllowedUrl(link.href, scope),
        }));

        if (accessible) {
          for (const link of links) {
            if (link.external || !link.text) continue;
            if (item.depth >= scope.maxDepth) continue;
            if (pages.length + queue.length >= scope.maxPages) break;
            push(link.href, item.depth + 1);
          }
        }

        const pageUrl = page.url() || item.url;
        if (
          accessible &&
          data.navLinks.length > 0 &&
          item.depth < scope.maxDepth
        ) {
          // SPA routes live behind hash links (href="#") or JS handlers, so the
          // link queue never sees them. Click safe navigation anchors, record
          // where they land, then come back for the next candidate. Destructive
          // labels are filtered twice (page and runner) and buttons are never
          // clicked, so this cannot submit forms or mutate the cart.
          let probes = 0;
          for (const candidate of data.navLinks) {
            if (probes >= 6) break;
            if (pages.length + queue.length >= scope.maxPages) break;
            if (
              /logout|sign out|log out|reset|delete|remove|checkout|pay|purchase|add to cart|buy now|cancel/i.test(
                candidate.name,
              )
            ) {
              continue;
            }
            const locator = candidate.selector
              ? page.locator(candidate.selector).first()
              : page
                  .getByRole("link", { name: candidate.name, exact: true })
                  .first();
            if (!(await locator.isVisible().catch(() => false))) continue;
            probes += 1;
            const before = keyOf(page.url());
            const knownPages = new Set(context.pages());
            try {
              await locator.click({ timeout: 4000 });
              await page
                .waitForLoadState("domcontentloaded", { timeout: 4000 })
                .catch(() => undefined);
              await page.waitForTimeout(500);
              const after = page.url();
              if (after && /^https?:/.test(after) && keyOf(after) !== before) {
                push(after, item.depth + 1);
              }
            } catch {
              // A click that never lands is not worth retrying.
            }
            // A target="_blank" navigation leaves a stray tab; crawl its URL
            // once and close it so the run keeps a single page per iteration.
            for (const extra of context.pages()) {
              if (knownPages.has(extra)) continue;
              const extraUrl = extra.url();
              if (extraUrl && /^https?:/.test(extraUrl)) {
                push(extraUrl, item.depth + 1);
              }
              await extra.close().catch(() => undefined);
            }
            await page
              .goto(pageUrl, {
                waitUntil: "domcontentloaded",
                timeout: Math.min(scope.sessionTimeoutSec * 1000, 45_000),
              })
              .catch(() => undefined);
            await page.waitForTimeout(250);
          }
        }

        pages.push({
          url: pageUrl,
          title: title.slice(0, 200),
          status,
          depth: item.depth,
          accessible,
          note,
          screenshot,
          headings: data.headings.map((heading) => heading.slice(0, 160)),
          links: links.slice(0, 40),
          buttons: data.buttons.map((button) => button.slice(0, 120)).slice(0, 20),
          inputs: inputs.slice(0, 40).map((input) => ({
            ...input,
            label: input.label.slice(0, 120),
            name: input.name.slice(0, 120),
            type: input.type.slice(0, 40),
          })),
          forms: data.forms.map((form) => ({
            action: form.action.slice(0, 400),
            method: form.method.slice(0, 12),
            fields: form.fields,
            submitLabel: form.submitLabel?.slice(0, 120),
          })),
          consoleErrors: consoleErrors.length,
          networkFailures: networkFailures.length,
        });

        if (consoleErrors.length > 0) {
          limitations.push(
            `${consoleErrors.length} console error(s) were observed on ${item.url}.`,
          );
        }
        if (networkFailures.length > 0) {
          limitations.push(
            `${networkFailures.length} network request(s) failed on ${item.url}.`,
          );
        }
      } catch (error) {
        note = error instanceof Error ? error.message.slice(0, 500) : String(error);
        pages.push({
          url: item.url,
          title: "",
          status,
          depth: item.depth,
          accessible: false,
          note,
          headings: [],
          links: [],
          buttons: [],
          inputs: [],
          forms: [],
          consoleErrors: consoleErrors.length,
          networkFailures: networkFailures.length,
        });
        limitations.push(`Could not explore ${item.url}: ${note}`);
      } finally {
        page.off("console", onConsole as never);
        page.off("requestfailed", onFailed as never);
        await page.close().catch(() => undefined);
      }

      await options.sink.progress({
        pages: [...pages],
        progress: {
          explored: pages.length,
          queued: queue.length,
          total: Math.min(scope.maxPages, pages.length + queue.length),
        },
        limitations: [...limitations],
        authRequired,
        loginSucceeded,
        sitemapUsed,
      });
    }

    if (queue.length > 0) {
      limitations.push(
        `Exploration stopped at the configured ${scope.maxPages}-page limit with ${queue.length} URL(s) still queued.`,
      );
    }
    if (pages.length === 0) {
      limitations.push("No page could be explored.");
    }

    await writeFile(
      path.join(artifactDir, "exploration.json"),
      JSON.stringify(
        {
          test: job.testName,
          baseUrl: job.baseUrl,
          scope,
          generatedAt: new Date().toISOString(),
          pages,
          limitations,
          authRequired,
          loginSucceeded,
          sitemapUsed,
        },
        null,
        2,
      ),
      "utf8",
    ).catch(() => undefined);

    return { pages, limitations, authRequired, loginSucceeded, sitemapUsed };
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}

export { resolveUrl };
