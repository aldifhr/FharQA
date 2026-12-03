import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const http = httpRouter();

const GITHUB_AUTHORIZE = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN = "https://github.com/login/oauth/access_token";
const GITHUB_USER = "https://api.github.com/user";
const SCOPES = "repo read:user";

function requestBase(request: Request): string {
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

function safeReturnUrl(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function page({
  status,
  title,
  message,
  detail,
  returnUrl,
  close,
}: {
  status: number;
  title: string;
  message: string;
  detail?: string;
  returnUrl?: string | null;
  close?: boolean;
}): Response {
  const link = returnUrl
    ? `<a class="button" href="${escapeHtml(returnUrl)}">Back to fharQA</a>`
    : "";
  const safeDetail = detail
    ? `<pre>${escapeHtml(detail)}</pre>`
    : "";
  const script = close
    ? `<script>
      if (window.opener && !window.opener.closed) {
        try {
          window.opener.postMessage({ type: "fharqa:tool-connected", provider: "github" }, "*");
        } catch (error) {}
        setTimeout(function () { window.close(); }, 600);
      }
    </script>`
    : `<script>
      document.getElementById("close")?.addEventListener("click", function () { window.close(); });
    </script>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} · fharQA</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111318; color: #e7e9ee; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  main { width: min(420px, calc(100% - 40px)); border: 1px solid #2a2e37; border-radius: 16px; background: #191c23; padding: 24px; }
  .mark { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: #232733; color: #a9b6ff; font-weight: 700; }
  h1 { margin: 14px 0 6px; font-size: 17px; }
  p { margin: 0 0 12px; color: #9aa2b1; }
  pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; background: #12151b; border: 1px solid #2a2e37; border-radius: 10px; padding: 10px; color: #ff9b9f; }
  .actions { display: flex; gap: 8px; margin-top: 16px; }
  .button { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid #3a4150; background: #232733; color: #e7e9ee; text-decoration: none; }
  .button.primary { background: #6f7bff; border-color: #6f7bff; color: #fff; }
  button { cursor: pointer; font: inherit; }
</style>
</head>
<body>
<main>
  <div class="mark">f</div>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(message)}</p>
  ${safeDetail}
  <div class="actions">
    ${link}
    <button class="button ${link ? "" : "primary"}" id="close" type="button">Close window</button>
  </div>
</main>
${script}
</body>
</html>`;

  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

http.route({
  path: "/oauth/github/start",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId") as Id<"projects"> | null;
    const returnUrl = safeReturnUrl(url.searchParams.get("returnUrl"));

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return page({
        status: 500,
        title: "GitHub OAuth is not configured",
        message:
          "Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET on the Convex deployment, then try again.",
        returnUrl,
      });
    }
    if (!projectId) {
      return page({
        status: 400,
        title: "Missing project",
        message: "Open Connect tools from a project and start again.",
        returnUrl,
      });
    }

    const exists = await ctx.runQuery(internal.tools.projectExists, {
      projectId,
    });
    if (!exists) {
      return page({
        status: 404,
        title: "Project not found",
        message: "This project no longer exists.",
        returnUrl,
      });
    }

    const state = await ctx.runMutation(internal.tools.createOauthState, {
      projectId,
      provider: "github",
      returnUrl,
    });

    const redirectUri =
      process.env.GITHUB_REDIRECT_URI?.trim() ||
      `${requestBase(request)}/oauth/github/callback`;

    const authorize = new URL(GITHUB_AUTHORIZE);
    authorize.searchParams.set("client_id", clientId);
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("scope", SCOPES);
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("allow_signup", "false");

    return new Response(null, {
      status: 302,
      headers: {
        Location: authorize.toString(),
        "Cache-Control": "no-store",
      },
    });
  }),
});

http.route({
  path: "/oauth/github/callback",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const oauthError =
      url.searchParams.get("error_description") ??
      url.searchParams.get("error");

    const consumed = state
      ? ((await ctx.runMutation(internal.tools.consumeOauthState, {
          state,
        })) as {
          projectId: Id<"projects">;
          returnUrl: string | null;
        } | null)
      : null;
    const returnUrl = consumed?.returnUrl ?? null;

    if (oauthError) {
      return page({
        status: 400,
        title: "GitHub connection canceled",
        message: oauthError,
        returnUrl,
      });
    }
    if (!code || !state) {
      return page({
        status: 400,
        title: "Invalid callback",
        message: "GitHub did not return an authorization code.",
        returnUrl,
      });
    }
    if (!consumed) {
      return page({
        status: 400,
        title: "Connection link expired",
        message:
          "This GitHub connection link was already used or took too long. Start again from Connect tools.",
        returnUrl,
      });
    }

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return page({
        status: 500,
        title: "GitHub OAuth is not configured",
        message:
          "Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET on the Convex deployment, then try again.",
        returnUrl,
      });
    }

    const redirectUri =
      process.env.GITHUB_REDIRECT_URI?.trim() ||
      `${requestBase(request)}/oauth/github/callback`;

    let tokenResponse: Response;
    try {
      tokenResponse = await fetch(GITHUB_TOKEN, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return page({
        status: 502,
        title: "Could not reach GitHub",
        message: "The token exchange failed.",
        detail: reason,
        returnUrl,
      });
    }

    const payload = (await tokenResponse.json().catch(() => null)) as {
      access_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    } | null;

    if (!tokenResponse.ok || !payload?.access_token) {
      return page({
        status: 400,
        title: "GitHub did not authorize the app",
        message:
          payload?.error_description ??
          payload?.error ??
          `GitHub returned ${tokenResponse.status}.`,
        returnUrl,
      });
    }

    const token = payload.access_token;

    let profileResponse: Response;
    try {
      profileResponse = await fetch(GITHUB_USER, {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "fharQA",
        },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return page({
        status: 502,
        title: "Could not reach GitHub",
        message: "The profile lookup failed.",
        detail: reason,
        returnUrl,
      });
    }

    if (!profileResponse.ok) {
      return page({
        status: 400,
        title: "Could not read the GitHub account",
        message: `GitHub returned ${profileResponse.status} for the user profile.`,
        returnUrl,
      });
    }

    const profile = (await profileResponse.json()) as {
      login?: string;
      avatar_url?: string;
      html_url?: string;
    };
    const account = profile.login?.trim();
    if (!account) {
      return page({
        status: 400,
        title: "Could not read the GitHub account",
        message: "GitHub did not return a login name.",
        returnUrl,
      });
    }

    await ctx.runMutation(internal.tools.saveConnection, {
      projectId: consumed.projectId,
      provider: "github",
      account,
      accountUrl: profile.html_url,
      avatarUrl: profile.avatar_url,
      scopes: (payload.scope ?? "")
        .split(",")
        .map((scope) => scope.trim())
        .filter(Boolean),
      token,
    });

    return page({
      status: 200,
      title: "GitHub connected",
      message: `Signed in as @${account}. This window can be closed.`,
      returnUrl,
      close: true,
    });
  }),
});

export default http;
