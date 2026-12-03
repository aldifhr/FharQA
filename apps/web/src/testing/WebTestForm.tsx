import { useState, type FormEvent } from "react";
import type { Doc, Id } from "@convex/_generated/dataModel";
import {
  Button,
  Field,
  TextInput,
  formClassName,
  formGridClassName,
  modalActionsClassName,
  selectClassName,
  textareaClassName,
  tagsClassName,
  tagClassName,
} from "../components/ui";
import { cn } from "../lib/utils";
import { WEB_TEST_TYPES, WEB_TEST_TYPE_LABELS } from "../lib/web";

export type WebAuthType = "none" | "username_password" | "basic" | "custom";
export type WebScopeMode = "full" | "specific_pages" | "sitemap" | "url_list";

export interface WebTestPayload {
  name: string;
  url: string;
  environment: "development" | "staging" | "production";
  description?: string;
  auth?: {
    type: WebAuthType;
    username?: string;
    password?: string;
    basicUsername?: string;
    basicPassword?: string;
    loginUrl?: string;
    loginSelector?: string;
    instructions?: string;
    headers?: Array<{ name: string; value: string }>;
  };
  scope: {
    mode: WebScopeMode;
    maxPages: number;
    maxDepth: number;
    allowedDomain: string;
    exclusions: string[];
    sessionTimeoutSec: number;
    viewportWidth: number;
    viewportHeight: number;
    urls: string[];
    sitemapUrl?: string;
  };
  testingTypes: Array<(typeof WEB_TEST_TYPES)[number]>;
}

const AUTH_OPTIONS: Array<{ value: WebAuthType; label: string }> = [
  { value: "none", label: "No authentication" },
  { value: "username_password", label: "Username & password" },
  { value: "basic", label: "HTTP Basic" },
  { value: "custom", label: "Custom headers" },
];

const SCOPE_OPTIONS: Array<{ value: WebScopeMode; label: string }> = [
  { value: "full", label: "Full website (crawl in-domain links)" },
  { value: "specific_pages", label: "Specific pages" },
  { value: "sitemap", label: "Sitemap" },
  { value: "url_list", label: "URL list" },
];

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function lines(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseHeaders(value: string): Array<{ name: string; value: string }> {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf(":");
      if (at < 0) return { name: line, value: "" };
      return { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    })
    .filter((header) => header.name.length > 0);
}

export function WebTestForm({
  projectId,
  initial,
  submitLabel,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  projectId: Id<"projects">;
  initial?: Doc<"webTests"> & { hasCredentials?: boolean };
  submitLabel: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (payload: WebTestPayload) => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [authType, setAuthType] = useState<WebAuthType>(
    initial?.authType ?? "none",
  );
  const [scopeMode, setScopeMode] = useState<WebScopeMode>(
    initial?.scope.mode ?? "full",
  );
  const [testingTypes, setTestingTypes] = useState<string[]>(
    initial?.testingTypes ?? ["functional", "ui", "form_validation"],
  );

  const editing = Boolean(initial);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    const wantsAuth =
      authType !== "none" &&
      (!editing ||
        authType !== initial?.authType ||
        [
          "authUsername",
          "authPassword",
          "authBasicUsername",
          "authBasicPassword",
          "authHeaders",
        ].some((key) => text(data, key).length > 0));

    const password = text(data, "authPassword");
    const basicPassword = text(data, "authBasicPassword");
    const headers = parseHeaders(text(data, "authHeaders"));

    const auth =
      authType === "none"
        ? { type: "none" as const }
        : wantsAuth
          ? {
              type: authType,
              username: text(data, "authUsername") || undefined,
              password: password || undefined,
              basicUsername: text(data, "authBasicUsername") || undefined,
              basicPassword: basicPassword || undefined,
              loginUrl: text(data, "authLoginUrl") || undefined,
              loginSelector: text(data, "authLoginSelector") || undefined,
              instructions: text(data, "authInstructions") || undefined,
              headers: headers.length > 0 ? headers : undefined,
            }
          : undefined;

    const payload: WebTestPayload = {
      name: text(data, "name"),
      url: text(data, "url"),
      environment: (text(data, "environment") ||
        "staging") as WebTestPayload["environment"],
      description: text(data, "description") || undefined,
      ...(auth ? { auth } : {}),
      scope: {
        mode: scopeMode,
        maxPages: Number(text(data, "maxPages")) || 10,
        maxDepth: Number(text(data, "maxDepth")) || 2,
        allowedDomain:
          text(data, "allowedDomain") ||
          (() => {
            try {
              return new URL(text(data, "url")).hostname;
            } catch {
              return "";
            }
          })(),
        exclusions: lines(text(data, "exclusions")),
        sessionTimeoutSec: Number(text(data, "sessionTimeoutSec")) || 120,
        viewportWidth: Number(text(data, "viewportWidth")) || 1440,
        viewportHeight: Number(text(data, "viewportHeight")) || 900,
        urls: lines(text(data, "urls")),
        sitemapUrl: text(data, "sitemapUrl") || undefined,
      },
      testingTypes: testingTypes as WebTestPayload["testingTypes"],
    };
    void onSubmit(payload);
  }

  function toggleType(value: string) {
    setTestingTypes((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  return (
    <form className={formClassName} onSubmit={submit} data-testid="web-test-form">
      {error ? (
        <p className="rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
          {error}
        </p>
      ) : null}

      <div className={formGridClassName}>
        <Field label="Test name">
          <TextInput
            name="name"
            required
            minLength={3}
            defaultValue={initial?.name ?? ""}
            placeholder="Storefront checkout"
          />
        </Field>
        <Field label="Environment">
          <select
            name="environment"
            className={selectClassName}
            defaultValue={initial?.environment ?? "staging"}
          >
            <option value="development">Development</option>
            <option value="staging">Staging</option>
            <option value="production">Production</option>
          </select>
        </Field>
      </div>

      <Field label="Website URL">
        <TextInput
          name="url"
          type="url"
          required
          defaultValue={initial?.url ?? ""}
          placeholder="https://staging.example.com"
        />
      </Field>

      <Field label="Description">
        <textarea
          name="description"
          rows={2}
          className={textareaClassName}
          defaultValue={initial?.description ?? ""}
          placeholder="What this website test covers"
        />
      </Field>

      <fieldset className="rounded-xl border border-line p-3.5">
        <legend className="px-1 text-[12.5px] font-medium text-ink-2">
          Testing types
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {WEB_TEST_TYPES.map((type) => {
            const active = testingTypes.includes(type);
            return (
              <button
                key={type}
                type="button"
                aria-pressed={active}
                onClick={() => toggleType(type)}
                className={cn(
                  "h-7 cursor-pointer rounded-full border px-2.5 text-[11.5px]",
                  active
                    ? "border-brand/30 bg-brand/10 text-ink"
                    : "border-line bg-card text-faint hover:bg-soft",
                )}
              >
                {WEB_TEST_TYPE_LABELS[type]}
              </button>
            );
          })}
        </div>
        {testingTypes.length === 0 ? (
          <p className="mt-1.5 text-[11.5px] text-warn">
            Select at least one testing type.
          </p>
        ) : null}
      </fieldset>

      <fieldset className="rounded-xl border border-line p-3.5">
        <legend className="px-1 text-[12.5px] font-medium text-ink-2">
          Scope & limits
        </legend>
        <div className={formGridClassName}>
          <Field label="Scope mode">
            <select
              className={selectClassName}
              value={scopeMode}
              onChange={(event) => setScopeMode(event.target.value as WebScopeMode)}
            >
              {SCOPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Allowed domain" hint="Links outside this domain are never followed.">
            <TextInput
              name="allowedDomain"
              defaultValue={initial?.scope.allowedDomain ?? ""}
              placeholder="staging.example.com"
            />
          </Field>
          <Field label="Max pages">
            <TextInput
              name="maxPages"
              type="number"
              min={1}
              max={40}
              defaultValue={initial?.scope.maxPages ?? 10}
            />
          </Field>
          <Field label="Max depth">
            <TextInput
              name="maxDepth"
              type="number"
              min={0}
              max={6}
              defaultValue={initial?.scope.maxDepth ?? 2}
            />
          </Field>
          <Field label="Session timeout (sec)">
            <TextInput
              name="sessionTimeoutSec"
              type="number"
              min={15}
              max={900}
              defaultValue={initial?.scope.sessionTimeoutSec ?? 120}
            />
          </Field>
          <Field label="Viewport" hint="Width × height">
            <div className="flex gap-2">
              <TextInput
                name="viewportWidth"
                type="number"
                min={320}
                max={3840}
                defaultValue={initial?.scope.viewportWidth ?? 1440}
              />
              <TextInput
                name="viewportHeight"
                type="number"
                min={320}
                max={2160}
                defaultValue={initial?.scope.viewportHeight ?? 900}
              />
            </div>
          </Field>
        </div>

        {scopeMode === "specific_pages" || scopeMode === "url_list" ? (
          <div className="mt-3">
            <Field label="Page URLs" hint="One URL per line. Must stay inside the allowed domain.">
              <textarea
                name="urls"
                rows={4}
                className={textareaClassName}
                defaultValue={(initial?.scope.urls ?? []).join("\n")}
              />
            </Field>
          </div>
        ) : null}

        {scopeMode === "sitemap" ? (
          <div className="mt-3">
            <Field label="Sitemap URL" hint="Defaults to /sitemap.xml on the website URL.">
              <TextInput
                name="sitemapUrl"
                type="url"
                defaultValue={initial?.scope.sitemapUrl ?? ""}
              />
            </Field>
          </div>
        ) : null}

        <div className="mt-3">
          <Field
            label="Exclusions"
            hint="URL fragments to skip (one per line). Plain text or * wildcards."
          >
            <textarea
              name="exclusions"
              rows={2}
              className={textareaClassName}
              defaultValue={(initial?.scope.exclusions ?? []).join("\n")}
              placeholder="logout&#10;/admin&#10;*delete*"
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="rounded-xl border border-line p-3.5">
        <legend className="px-1 text-[12.5px] font-medium text-ink-2">
          Authentication
        </legend>
        <Field label="Authentication type">
          <select
            className={selectClassName}
            value={authType}
            onChange={(event) => setAuthType(event.target.value as WebAuthType)}
          >
            {AUTH_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        {editing && authType !== "none" ? (
          <p className="mt-2 text-[11.5px] text-faint">
            Credentials are encrypted at rest. Leave fields blank to keep the
            stored secret
            {initial?.authUsernameMask ? ` (${initial.authUsernameMask})` : ""}.
          </p>
        ) : null}

        <p className="mt-2 text-[11.5px] text-faint">
          If no credentials are stored here, the project default environment
          supplies them through QA_USERNAME and QA_PASSWORD (or TEST_* / E2E_*
          aliases).
        </p>

        {authType === "username_password" ? (
          <div className={cn(formGridClassName, "mt-3")}>
            <Field label="Username" hint="Stored encrypted, masked in the UI.">
              <TextInput
                name="authUsername"
                autoComplete="off"
                defaultValue={initial?.authType === "username_password" ? "" : ""}
                placeholder={initial?.authUsernameMask ?? "qa-bot@example.com"}
              />
            </Field>
            <Field label="Password">
              <TextInput
                name="authPassword"
                type="password"
                autoComplete="new-password"
                placeholder={initial?.authType === "username_password" ? "••••••••" : ""}
              />
            </Field>
            <Field label="Login URL" hint="Defaults to the website URL.">
              <TextInput
                name="authLoginUrl"
                type="url"
                defaultValue={initial?.loginUrl ?? ""}
              />
            </Field>
            <Field label="Submit selector" hint="Optional CSS selector for the login button.">
              <TextInput
                name="authLoginSelector"
                defaultValue={initial?.loginSelector ?? ""}
                placeholder='button[type="submit"]'
              />
            </Field>
          </div>
        ) : null}

        {authType === "basic" ? (
          <div className={cn(formGridClassName, "mt-3")}>
            <Field label="Basic username">
              <TextInput
                name="authBasicUsername"
                autoComplete="off"
                placeholder={initial?.authUsernameMask ?? ""}
              />
            </Field>
            <Field label="Basic password">
              <TextInput
                name="authBasicPassword"
                type="password"
                autoComplete="new-password"
                placeholder={initial?.authType === "basic" ? "••••••••" : ""}
              />
            </Field>
          </div>
        ) : null}

        {authType === "custom" ? (
          <div className="mt-3 flex flex-col gap-3">
            <Field
              label="Headers"
              hint="One per line as Name: value. Stored encrypted."
            >
              <textarea
                name="authHeaders"
                rows={3}
                className={textareaClassName}
                placeholder="Authorization: Bearer …"
              />
            </Field>
            {initial?.authType === "custom" && initial.hasCredentials ? (
              <p className="text-[11.5px] text-faint">
                A custom header set is already stored. Enter headers only to
                replace it.
              </p>
            ) : null}
          </div>
        ) : null}

        {authType !== "none" ? (
          <div className="mt-3">
            <Field label="Notes for reviewers" hint="Never paste raw secrets here.">
              <textarea
                name="authInstructions"
                rows={2}
                className={textareaClassName}
                defaultValue={initial?.authInstructions ?? ""}
                placeholder="Login as the QA account; OTP handled by the team vault."
              />
            </Field>
          </div>
        ) : null}
      </fieldset>

      <div className={cn(modalActionsClassName, "!m-0 !border-0 !p-0")}>
        {onCancel ? (
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          disabled={busy || testingTypes.length === 0}
        >
          {busy ? "Saving…" : submitLabel}
        </Button>
      </div>

      <div className={tagsClassName}>
        <span className={tagClassName}>credentials never sent to AI</span>
        <span className={tagClassName}>CAPTCHA / MFA not bypassed</span>
      </div>
    </form>
  );
}
