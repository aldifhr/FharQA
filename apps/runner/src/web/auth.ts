import type { Browser, BrowserContext, Page } from "playwright";
import type { WebCredentials, WebScope } from "../types";

export interface WebAuthJob {
  baseUrl: string;
  authType: "none" | "username_password" | "basic" | "custom";
  credentials: WebCredentials | null;
  loginUrl?: string;
  loginSelector?: string;
  authInstructions?: string;
  scope: WebScope;
}

export function allowedHost(hostname: string, allowedDomain: string): boolean {
  const host = hostname.toLowerCase();
  const allowed = allowedDomain.toLowerCase().replace(/^\.+|\.+$/g, "");
  return host === allowed || host.endsWith(`.${allowed}`);
}

export function isAllowedUrl(value: string | URL, scope: WebScope): boolean {
  try {
    const url = typeof value === "string" ? new URL(value) : value;
    return /^https?:$/.test(url.protocol) && allowedHost(url.hostname, scope.allowedDomain);
  } catch {
    return false;
  }
}

export function resolveUrl(value: string, baseUrl: string): string {
  return new URL(value, baseUrl).toString();
}

export type WebStorageState = Awaited<
  ReturnType<BrowserContext["storageState"]>
>;

export async function createWebContext(
  browser: Browser,
  job: WebAuthJob,
  storageState?: WebStorageState,
  options?: {
    recordVideo?: { dir: string; size?: { width: number; height: number } };
  },
): Promise<BrowserContext> {
  const context = await browser.newContext({
    storageState,
    viewport: {
      width: job.scope.viewportWidth,
      height: job.scope.viewportHeight,
    },
    ignoreHTTPSErrors: false,
    recordVideo: options?.recordVideo,
    extraHTTPHeaders:
      job.authType === "custom" ? job.credentials?.headers : undefined,
    httpCredentials:
      job.authType === "basic" &&
      job.credentials?.basicUsername &&
      job.credentials?.basicPassword
        ? {
            username: job.credentials.basicUsername,
            password: job.credentials.basicPassword,
          }
        : undefined,
  });
  context.setDefaultTimeout(Math.min(job.scope.sessionTimeoutSec * 1000, 45_000));
  context.setDefaultNavigationTimeout(
    Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
  );
  return context;
}

const CAPTCHA_RE =
  /captcha|recaptcha|hcaptcha|turnstile|verify you are human|i'?m not a robot/i;
const MFA_RE =
  /one[- ]time|otp|two[- ]factor|2fa|verification code|authenticator|mfa/i;

export interface LoginResult {
  attempted: boolean;
  succeeded: boolean;
  authRequired: boolean;
  limitation?: string;
  page: Page;
}

export async function performLogin(
  context: BrowserContext,
  job: WebAuthJob,
  log: (line: string) => void,
): Promise<LoginResult> {
  const page = await context.newPage();
  const credentials = job.credentials;

  if (job.authType === "basic") {
    if (!credentials?.basicUsername || !credentials?.basicPassword) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation: "HTTP Basic credentials are not configured.",
        page,
      };
    }
    log("HTTP Basic authentication is applied to every request through the browser context.");
    return { attempted: true, succeeded: true, authRequired: true, page };
  }

  if (job.authType === "custom") {
    const headerCount = Object.keys(credentials?.headers ?? {}).length;
    if (headerCount === 0) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "Custom authentication has no headers. Configure headers or run the test without custom auth.",
        page,
      };
    }
    log(`Custom authentication applied as ${headerCount} request header(s).`);
    return { attempted: true, succeeded: true, authRequired: true, page };
  }

  if (job.authType === "none") {
    return { attempted: false, succeeded: false, authRequired: false, page };
  }

  if (!credentials?.username || !credentials.password) {
    return {
      attempted: true,
      succeeded: false,
      authRequired: true,
      limitation: "Username/password credentials are not configured.",
      page,
    };
  }

  const loginUrl = job.loginUrl?.trim() || job.baseUrl;
  if (!isAllowedUrl(loginUrl, job.scope)) {
    return {
      attempted: true,
      succeeded: false,
      authRequired: true,
      limitation:
        "Login URL is outside the allowed domain. Credentials were not sent.",
      page,
    };
  }

  log(`Signing in through ${loginUrl}`);
  try {
    const response = await page.goto(loginUrl, {
      waitUntil: "domcontentloaded",
      timeout: Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
    });
    if (!response || response.status() >= 500) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation: `Login page returned HTTP ${response?.status() ?? "no response"}.`,
        page,
      };
    }
    await page.waitForTimeout(400);

    const bodyText = await page.locator("body").innerText().catch(() => "");
    if (CAPTCHA_RE.test(bodyText)) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "A CAPTCHA challenge was detected. The runner does not bypass CAPTCHA.",
        page,
      };
    }

    const passwordInput = page.locator('input[type="password"]').first();
    const passwordCount = await passwordInput.count();
    if (passwordCount === 0) {
      if (MFA_RE.test(bodyText)) {
        return {
          attempted: true,
          succeeded: false,
          authRequired: true,
          limitation:
            "An MFA challenge was detected. The runner does not bypass MFA.",
          page,
        };
      }
      // Basic auth walls may already be satisfied by context credentials, or
      // the page may use a custom login form.
      log("No password field was found on the login page.");
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "No login form was detected. Provide a login URL or a custom login selector.",
        page,
      };
    }

    const usernameInput = page
      .locator(
        'input[type="email"], input[autocomplete="username"], input[name*="email" i], input[name*="user" i], input[type="text"]',
      )
      .first();
    if ((await usernameInput.count()) === 0) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation: "The login page has no detectable username field.",
        page,
      };
    }

    await usernameInput.fill(credentials.username);
    await passwordInput.fill(credentials.password);

    if (job.loginSelector?.trim()) {
      await page.locator(job.loginSelector.trim()).first().click();
    } else {
      const submit = page
        .locator(
          'button[type="submit"], input[type="submit"], button:has-text("Log in"), button:has-text("Login"), button:has-text("Sign in")',
        )
        .first();
      if ((await submit.count()) > 0) {
        await submit.click();
      } else {
        await passwordInput.press("Enter");
      }
    }

    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await page.waitForTimeout(1200);

    const afterText = await page.locator("body").innerText().catch(() => "");
    if (CAPTCHA_RE.test(afterText)) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "A CAPTCHA appeared after submitting the login form. The runner does not bypass CAPTCHA.",
        page,
      };
    }
    if (MFA_RE.test(afterText) && /code|verify|authenticator/i.test(afterText)) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "The login flow requires MFA. The runner does not bypass MFA.",
        page,
      };
    }

    const stillPassword = await page.locator('input[type="password"]').count();
    const stillOnLogin = /login|signin|sign-in/i.test(page.url());
    if (stillPassword > 0 && stillOnLogin) {
      return {
        attempted: true,
        succeeded: false,
        authRequired: true,
        limitation:
          "The login form is still visible after submission. Check the credentials or login selector.",
        page,
      };
    }

    log(`Authentication succeeded; now at ${page.url()}`);
    return { attempted: true, succeeded: true, authRequired: true, page };
  } catch (error) {
    return {
      attempted: true,
      succeeded: false,
      authRequired: true,
      limitation: `Authentication failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      page,
    };
  }
}

/** Mask configured secrets in inputs and text before capturing a screenshot. */
export async function scrubCredentials(
  page: Page,
  credentials: WebCredentials | null,
): Promise<void> {
  const secrets = [
    credentials?.username,
    credentials?.password,
    credentials?.basicUsername,
    credentials?.basicPassword,
    ...Object.values(credentials?.headers ?? {}),
  ].filter(
    (value): value is string => typeof value === "string" && value.length >= 3,
  );

  const payload = JSON.stringify(secrets);
  await page
    .evaluate(`(() => {
      const values = ${payload};
      for (const input of Array.from(document.querySelectorAll("input"))) {
        if (
          input.type === "password" ||
          values.some((value) => input.value === value)
        ) {
          input.value = "•••";
        }
      }
      if (values.length === 0) return;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const text = node.textContent || "";
        let next = text;
        for (const value of values) next = next.split(value).join("[redacted]");
        if (next !== text) node.textContent = next;
        node = walker.nextNode();
      }
    })()`)
    .catch(() => undefined);
}
