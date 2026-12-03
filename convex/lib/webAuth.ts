/**
 * Resolve the credentials used by website/QA runs.
 *
 * A website test can store its own encrypted credentials. When it has none,
 * the default environment of the test's project is used instead, so a team can
 * keep one set of credentials for all tests in a project. Environment values
 * are already stored encrypted by `convex/environments.ts`; this module only
 * maps them into the runner credential shape.
 */

import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { environmentForProject } from "../environments";
import { decryptSecret, type WebAuthSecret } from "./webCrypto";

export type EffectiveAuthType =
  | "none"
  | "username_password"
  | "basic"
  | "custom";

export interface EffectiveWebAuth {
  authType: EffectiveAuthType;
  credentials: WebAuthSecret | null;
  source: "test" | "environment" | null;
  environmentName?: string;
}

const USERNAME_KEYS = [
  "QA_USERNAME",
  "TEST_USERNAME",
  "E2E_USERNAME",
  "QA_EMAIL",
  "TEST_EMAIL",
  "LOGIN_EMAIL",
  "LOGIN_USERNAME",
  "EMAIL",
  "email",
  "USERNAME",
  "username",
] as const;

const PASSWORD_KEYS = [
  "QA_PASSWORD",
  "TEST_PASSWORD",
  "E2E_PASSWORD",
  "LOGIN_PASSWORD",
  "PASSWORD",
  "password",
] as const;

const BASIC_USERNAME_KEYS = [
  "QA_BASIC_USERNAME",
  "TEST_BASIC_USERNAME",
  "BASIC_USERNAME",
] as const;

const BASIC_PASSWORD_KEYS = [
  "QA_BASIC_PASSWORD",
  "TEST_BASIC_PASSWORD",
  "BASIC_PASSWORD",
] as const;

function pick(
  variables: Record<string, string>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = variables[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function headersFromEnvironment(
  variables: Record<string, string>,
): Record<string, string> | null {
  const raw = variables.QA_AUTH_HEADERS?.trim();
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(parsed)) {
      const key = name.trim();
      if (!key || typeof value !== "string") continue;
      headers[key] = value;
    }
    return Object.keys(headers).length > 0 ? headers : null;
  } catch {
    return null;
  }
}

function credentialsUsable(
  authType: EffectiveAuthType,
  credentials: WebAuthSecret,
): boolean {
  if (authType === "username_password") {
    return Boolean(credentials.username && credentials.password);
  }
  if (authType === "basic") {
    return Boolean(credentials.basicUsername && credentials.basicPassword);
  }
  if (authType === "custom") {
    return Object.keys(credentials.headers ?? {}).length > 0;
  }
  return false;
}

/**
 * Map project environment variables into credentials for the requested auth
 * type. With `authType: "none"` the type is inferred from whichever credential
 * variables exist, so an existing test starts authenticating as soon as the
 * project environment provides credentials.
 */
export function authFromEnvironment(
  authType: EffectiveAuthType,
  variables: Record<string, string> | undefined,
): EffectiveWebAuth | null {
  if (!variables) return null;

  const username = pick(variables, USERNAME_KEYS);
  const password = pick(variables, PASSWORD_KEYS);
  const userPass: WebAuthSecret | null =
    username && password ? { username, password } : null;

  const basicUsername = pick(variables, BASIC_USERNAME_KEYS);
  const basicPassword = pick(variables, BASIC_PASSWORD_KEYS);
  const basic: WebAuthSecret | null =
    basicUsername && basicPassword
      ? { basicUsername, basicPassword }
      : null;

  const headers = headersFromEnvironment(variables);
  const custom: WebAuthSecret | null = headers ? { headers } : null;

  if (authType === "username_password") {
    return userPass
      ? { authType, credentials: userPass, source: "environment" }
      : null;
  }
  if (authType === "basic") {
    return basic ? { authType, credentials: basic, source: "environment" } : null;
  }
  if (authType === "custom") {
    return custom
      ? { authType, credentials: custom, source: "environment" }
      : null;
  }

  if (userPass) {
    return {
      authType: "username_password",
      credentials: userPass,
      source: "environment",
    };
  }
  if (basic) {
    return { authType: "basic", credentials: basic, source: "environment" };
  }
  if (custom) {
    return { authType: "custom", credentials: custom, source: "environment" };
  }
  return null;
}

/**
 * Effective auth for a website test: stored test credentials win, then the
 * project default environment.
 */
export async function resolveWebAuth(
  ctx: QueryCtx | MutationCtx,
  test: Pick<Doc<"webTests">, "projectId" | "authType" | "authEnc">,
): Promise<EffectiveWebAuth> {
  if (test.authType !== "none" && test.authEnc) {
    const stored = await decryptSecret(test.authEnc);
    if (stored && credentialsUsable(test.authType, stored)) {
      return {
        authType: test.authType,
        credentials: stored,
        source: "test",
      };
    }
  }

  const environment = await environmentForProject(ctx, test.projectId);
  const fromEnvironment = environment
    ? authFromEnvironment(test.authType, environment.variables)
    : null;
  if (fromEnvironment && environment) {
    return { ...fromEnvironment, environmentName: environment.name };
  }

  return { authType: test.authType, credentials: null, source: null };
}
