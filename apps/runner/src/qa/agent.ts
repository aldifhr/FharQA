import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import type { QaAgentJob, QaGoalInput, QaPageInput, WebCredentials } from "../types";
import {
  createWebContext,
  isAllowedUrl,
  performLogin,
  resolveUrl,
  scrubCredentials,
  type WebStorageState,
} from "../web/auth";
import { startLiveView } from "./live";

export type QaVerdict =
  | "fully_verified"
  | "partially_verified"
  | "bugs_found"
  | "blocked"
  | "cannot_verify"
  | "not_run";

export interface QaStepInput {
  goalId: string;
  index: number;
  phase: "observe" | "plan" | "act" | "verify" | "finish";
  observation?: string;
  action?: string;
  target?: string;
  value?: string;
  result?: string;
  url?: string;
  screenshot?: string;
  reasoning?: string;
}

export interface QaAssertionOutcome {
  kind: string;
  expected: string;
  requirement: string;
  ref?: string;
  met: boolean;
  detail: string;
}

export interface QaResultPayload {
  goalId: string;
  verdict: QaVerdict;
  reasoning: string;
  confidence: number;
  actualOutcome: string;
  verification: Array<{ requirement: string; met: boolean; detail: string }>;
  assertions: QaAssertionOutcome[];
  steps: number;
  evidence: Array<{
    kind: "screenshot" | "video" | "artifact";
    path: string;
    label: string;
  }>;
  consoleErrors: string[];
  networkFailures: string[];
  durationMs: number;
  defect?: {
    title: string;
    description: string;
    severity: "critical" | "high" | "medium" | "low";
    expected: string;
    actual: string;
    stepsToReproduce: string[];
  };
}

export interface QaAgentSink {
  log: (line: string) => void;
  markRunning: (goalId: string) => Promise<void>;
  recordStep: (step: QaStepInput) => Promise<void>;
  saveResult: (payload: QaResultPayload) => Promise<void>;
  isCanceled: () => Promise<boolean>;
}

export interface ElementDescriptor {
  ref: string;
  role: string;
  name: string;
  tag: string;
  type?: string;
  href?: string;
  selector: string;
  testId?: string;
  disabled?: boolean;
}

export interface PageObservation {
  url: string;
  title: string;
  text: string;
  headings: string[];
  elements: ElementDescriptor[];
  dialogs: string[];
  hasPassword: boolean;
}

interface ActionPlan {
  action:
    | "goto"
    | "click"
    | "fill"
    | "press"
    | "select"
    | "check"
    | "wait"
    | "finish";
  ref?: string;
  value?: string;
  url?: string;
  key?: string;
  reasoning?: string;
  assertions?: Array<{
    kind: string;
    expected: string;
    requirement: string;
    ref?: string;
  }>;
  done?: boolean;
  summary?: string;
}

const MAX_STEPS = 14;
const MAX_OBSERVATION_TEXT = 2200;
const MAX_ELEMENTS = 48;
const MAX_HISTORY = 10;

const GUARDED_RE =
  /\b(delete|remove|destroy|drop|pay\b|payment|purchase|place order|confirm order|complete order|transfer|withdraw|publish|deactivate|cancel subscription|reset password|send invite|send email)\b/i;

const ASSERTION_KINDS = new Set([
  "text_visible",
  "text_absent",
  "url_contains",
  "url_not_contains",
  "url_not_equals",
  "title_contains",
  "element_visible",
  "element_enabled",
  "element_absent",
  "dialog_visible",
]);

const OBSERVE_SCRIPT = `(() => {
  const esc = (value) => (window.CSS && CSS.escape ? CSS.escape(value) : String(value).replace(/["\\\\]/g, "\\\\$&"));
  const isVisible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  };
  const nameOf = (el) => {
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim();
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const target = document.getElementById(labelledBy);
      if (target && target.textContent && target.textContent.trim()) return target.textContent.trim();
    }
    if (el.id) {
      const label = document.querySelector('label[for="' + esc(el.id) + '"]');
      if (label && label.textContent && label.textContent.trim()) return label.textContent.trim();
    }
    const wrapping = el.closest("label");
    if (wrapping && wrapping.textContent && wrapping.textContent.trim()) return wrapping.textContent.trim();
    const alt = el.getAttribute("alt");
    if (alt && alt.trim()) return alt.trim();
    const placeholder = el.getAttribute("placeholder");
    if (placeholder && placeholder.trim()) return placeholder.trim();
    const tag = el.tagName.toLowerCase();
    if (tag === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "submit" || type === "button") {
        const value = el.getAttribute("value");
        if (value && value.trim()) return value.trim();
      }
    }
    const title = el.getAttribute("title");
    if (title && title.trim()) return title.trim();
    const text = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    return text.slice(0, 120);
  };
  const roleOf = (el) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "summary") return "button";
    if (tag === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "search") return "searchbox";
      if (type === "submit" || type === "button" || type === "reset") return "button";
      if (type === "password") return "password";
      return "textbox";
    }
    return "generic";
  };
  const testIdOf = (el) => {
    for (const attr of ["data-testid", "data-test", "data-cy", "data-qa"]) {
      const value = el.getAttribute(attr);
      if (value && value.trim()) return value.trim();
    }
    return undefined;
  };
  const selectorOf = (el) => {
    for (const attr of ["data-testid", "data-test", "data-cy", "data-qa"]) {
      const value = el.getAttribute(attr);
      if (value && value.trim()) return '[' + attr + '="' + esc(value.trim()) + '"]';
    }
    if (el.id) return "#" + esc(el.id);
    const name = el.getAttribute("name");
    if (name) return el.tagName.toLowerCase() + '[name="' + esc(name) + '"]';
    const placeholder = el.getAttribute("placeholder");
    if (placeholder) return el.tagName.toLowerCase() + '[placeholder="' + esc(placeholder) + '"]';
    const aria = el.getAttribute("aria-label");
    if (aria) return el.tagName.toLowerCase() + '[aria-label="' + esc(aria) + '"]';
    const href = el.getAttribute("href");
    if (href && el.tagName.toLowerCase() === "a") return 'a[href="' + esc(href) + '"]';
    const parts = [];
    let node = el;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 4) {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) { parts.unshift(tag); break; }
      const siblings = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
      const index = siblings.indexOf(node) + 1;
      parts.unshift(tag + (siblings.length > 1 ? ":nth-of-type(" + index + ")" : ""));
      if (tag === "body") break;
      node = parent;
      depth += 1;
    }
    return parts.join(" > ");
  };
  const candidates = Array.from(document.querySelectorAll(
    'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [onclick]'
  )).filter((el) => isVisible(el));
  const seen = new Set();
  const elements = [];
  for (const el of candidates) {
    if (elements.length >= ${MAX_ELEMENTS}) break;
    const selector = selectorOf(el);
    if (!selector || seen.has(selector)) continue;
    seen.add(selector);
    const name = nameOf(el);
    if (!name) continue;
    const tag = el.tagName.toLowerCase();
    const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : undefined;
    elements.push({
      ref: "e" + (elements.length + 1),
      role: roleOf(el),
      name,
      tag,
      type: inputType,
      href: tag === "a" ? el.getAttribute("href") || undefined : undefined,
      selector,
      testId: testIdOf(el),
      disabled: Boolean(el.disabled),
    });
  }
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"], dialog[open]'))
    .filter((el) => isVisible(el))
    .map((el) => (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 400))
    .filter(Boolean);
  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
    .filter((el) => isVisible(el))
    .map((el) => (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12);
  return {
    url: location.href,
    title: document.title,
    text: (document.body ? document.body.innerText : "").replace(/\\n{3,}/g, "\\n\\n").trim(),
    headings,
    elements,
    dialogs,
    hasPassword: Boolean(document.querySelector('input[type="password"]')),
  };
})()`;

function compact(value: string, limit: number): string {
  const flat = value.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

function secretList(credentials: WebCredentials | null): string[] {
  return [
    credentials?.username,
    credentials?.password,
    credentials?.basicUsername,
    credentials?.basicPassword,
    ...Object.values(credentials?.headers ?? {}),
  ].filter(
    (value): value is string => typeof value === "string" && value.length >= 3,
  );
}

function redactText(text: string, credentials: WebCredentials | null): string {
  let output = text;
  for (const secret of secretList(credentials)) {
    output = output.split(secret).join("[redacted]");
  }
  return output;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function comparableUrl(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");
}

/**
 * Goals are written by a model and often omit the scheme or the "www." host
 * prefix. Ignore both when matching so a correct redirect is not a defect.
 */
function urlLiteralMatched(actual: string, expected: string): boolean {
  const needle = comparableUrl(expected);
  if (!needle) return false;
  return comparableUrl(actual).includes(needle);
}

function cleanQuoted(value: string): string {
  return value
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[.!]+$/g, "")
    .trim();
}

/**
 * "login-button", "add-to-cart", "checkout_complete" are element identifiers
 * (usually a data-test value), not visible copy. A model that quotes one of
 * them in "X is displayed" means the control, so the harness checks the
 * element instead of searching the page text and inventing a defect.
 */
function looksLikeElementId(value: string): boolean {
  const trimmed = cleanQuoted(value);
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (!/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+$/.test(trimmed)) return false;
  // Only all-lowercase (or kebab/snake) identifiers qualify; "Sign-In" style
  // copy stays a text check.
  return trimmed === trimmed.toLowerCase();
}

/**
 * Maps a human verification requirement to one mechanically checkable assertion.
 *
 * The planner never decides the polarity of a check. It may only attach a
 * requirement; this parser owns kind and expected value so a model cannot turn
 * "X is visible" into "X is absent" and claim a pass.
 */
export function parseRequirement(requirement: string): {
  kind: string;
  expected: string;
} | null {
  const raw = requirement.replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const quoted = raw.match(/["“”'‘’]([^"“”'‘’]{1,160})["“”'‘’]/)?.[1];
  const negative =
    /\b(?:not visible|not shown|not displayed|is absent|are absent|should be absent|no longer (?:contains|shows|displays|lists)|does not (?:contain|show|display|list)|doesn't (?:contain|show|display|list)|should not (?:contain|show|display|list)|must not (?:contain|show|display|list)|hidden)\b/i;
  const urlPattern =
    /^(?:the\s+)?(?:url|address|path|location)\s+(?:still\s+|now\s+|remains\s+)?(?:contains|includes|ends with|equals|is)\s+(.+)$/i;
  const titlePattern =
    /^(?:the\s+)?(?:page\s+)?title\s+(?:contains|includes|is)\s+(.+)$/i;
  const titleVisiblePattern =
    /^(?:the\s+)?(?:page\s+)?title\s+["“”'‘’]?(.+?)["“”'‘’]?\s+(?:is\s+)?(?:visible|shown|displayed|present)$/i;
  // Roles that name a control rather than page text. A <select> labelled
  // "Sort products" is never in body innerText, so treating it as text turns a
  // correct page into a false defect.
  const controlRoles =
    "field|button|link|input|tab|checkbox|radio|combobox|dropdown|select|switch|slider|menu|menuitem|option|control";
  const roleFirstPattern = new RegExp(
    `^(?:an?\\s+|the\\s+)?(?:${controlRoles})\\s+(?:named\\s+|labelled\\s+|labeled\\s+)?["“”'‘’]?(.+?)["“”'‘’]?\\s+(?:is|are|should be|must be|remains?|stays?)\\s+(?:still\\s+)?(?:visible|shown|displayed|present|enabled|clickable|usable)$`,
    "i",
  );
  const labelFirstPattern = new RegExp(
    `^(?:the\\s+)?["“”'‘’]?(.+?)["“”'‘’]?\\s+(?:${controlRoles})\\s+(?:is|are|should be|must be|remains?|stays?)\\s+(?:still\\s+)?(?:visible|shown|displayed|present|enabled|clickable|usable)$`,
    "i",
  );
  const roleLabelGonePattern = new RegExp(
    `^(?:the\\s+)?["“”'‘’]?(.+?)["“”'‘’]?\\s+(?:${controlRoles})s?\\s+(?:is|are|was|were|should be|must be)?\\s*(?:no longer|not)\\s+(?:visible|shown|displayed|present)$`,
    "i",
  );
  const dialogPattern = /^(?:a|the)\s+(?:visible\s+)?(?:dialog|modal|popup)\b(.*)$/i;
  const elementPattern =
    /^(?:the\s+)?element\s+(?:named\s+|labelled\s+|labeled\s+)?(.+?)\s+(?:is|should be|must be)\s+(?:visible|shown|displayed|present)$/i;
  const textLeadPattern =
    /^(?:the\s+)?(?:visible\s+)?(?:text|message|heading|label|caption|copy)\s+(?:saying\s+|reading\s+)?(.+?)\s+(?:is|should be|must be|remains|stays)\s+(?:visible|shown|displayed|present|absent|hidden|not visible|not shown)$/i;
  const showPattern =
    /^(?:the\s+)?(?:page|screen|view)\s+(?:shows|displays|contains|lists|renders)\s+(.+)$/i;
  const visibleTailPattern =
    /^(.+?)\s+(?:is|should be|must be|are|should remain)\s+(?:visible|shown|displayed|present|absent|hidden|not visible|not shown)$/i;

  const valueFrom = (source: string): string => {
    const trimmed = source.trim();
    if (quoted && trimmed.includes(quoted)) return cleanQuoted(quoted);
    return cleanQuoted(trimmed);
  };

  const urlIsNotPattern =
    /^(?:the\s+)?(?:url|address|path|location)\s+(?:is|should be|must be)\s+(?:not|no longer)\s+(.+)$/i;
  const urlRemainPattern =
    /^(?:the\s+)?(?:url|address|path|location)\s+(?:remains?|stays?)\s+(.+)$/i;
  const urlNoContainPattern =
    /^(?:the\s+)?(?:url|address|path|location)\s+(?:does not|doesn't|should not|must not)\s+(?:contain|include)\s+(.+)$/i;

  const urlValueFrom = (source: string): string => {
    const strip = (value: string) =>
      cleanQuoted(value)
        .replace(/^(?:exactly|still|now|currently|the)\s+/i, "")
        .trim();
    const trimmed = source.trim();
    if (quoted && trimmed.includes(quoted)) return strip(quoted);
    // Drop trailing clauses such as "after submitting \"Login\"" so only the URL remains.
    const clause = trimmed.split(/\s+(?:after|once|when|following|upon)\s+/i)[0]?.trim() ?? "";
    return strip(clause);
  };

  const urlNoContainMatch = raw.match(urlNoContainPattern);
  if (urlNoContainMatch) {
    const expected = urlValueFrom(urlNoContainMatch[1]);
    return expected ? { kind: "url_not_contains", expected } : null;
  }
  const urlIsNotMatch = raw.match(urlIsNotPattern);
  if (urlIsNotMatch) {
    const expected = urlValueFrom(urlIsNotMatch[1]);
    return expected ? { kind: "url_not_equals", expected } : null;
  }
  const urlRemainMatch = raw.match(urlRemainPattern);
  if (urlRemainMatch) {
    const expected = urlValueFrom(urlRemainMatch[1]);
    return expected ? { kind: "url_contains", expected } : null;
  }
  const urlMatch = raw.match(urlPattern);
  if (urlMatch) {
    const expected = urlValueFrom(urlMatch[1]);
    if (!expected) return null;
    // Never emit a positive URL check whose expected literal is a negated phrase.
    if (/^not\b/i.test(expected)) {
      const stripped = cleanQuoted(expected.replace(/^not\s+/i, ""));
      return stripped ? { kind: "url_not_equals", expected: stripped } : null;
    }
    return { kind: "url_contains", expected };
  }
  const titleMatch = raw.match(titlePattern);
  if (titleMatch) {
    const expected = cleanQuoted(titleMatch[1]);
    return expected ? { kind: "title_contains", expected } : null;
  }
  const titleVisibleMatch = raw.match(titleVisiblePattern);
  if (titleVisibleMatch) {
    const expected = cleanQuoted(titleVisibleMatch[1]);
    return expected ? { kind: "title_contains", expected } : null;
  }
  // Attribute-value checks (e.g. "type equals password") are not supported.
  // Reject them instead of degrading to a visible-text check that always fails.
  if (
    /\b(?:has|have|with)\s+(?:the\s+)?attribute\b|\battributes?\s+\w+\s+(?:equal|equals|=)\b/i.test(
      raw,
    )
  ) {
    return null;
  }
  const testIdPattern =
    /\b(?:data-testid|data-test|data-cy|data-qa)\s+["“”'‘’]?([A-Za-z0-9_.:-]+)["“”'‘’]?/i;
  const testIdMatch = raw.match(testIdPattern);
  if (testIdMatch) {
    const expected = testIdMatch[1];
    const gone =
      /\b(?:no longer|not)\s+(?:visible|shown|displayed|present|there)\b|\b(?:is|are|was|were)\s+(?:absent|gone|missing|removed)\b/i.test(
        raw,
      );
    if (gone) return { kind: "element_absent", expected };
    const enabled =
      /\b(?:is|are|should be|must be|remains|stays)\s+(?:still\s+)?(?:enabled|clickable|usable)\b/i.test(
        raw,
      ) || /\bvisible and enabled\b/i.test(raw);
    return { kind: enabled ? "element_enabled" : "element_visible", expected };
  }
  const elementNameFrom = (source: string): string | null => {
    const expected = cleanQuoted(source)
      .replace(/["“”'‘’]/g, "")
      .trim();
    // One assertion can only track one element; compound names are skipped
    // instead of being checked as a single (never matching) label.
    if (!expected || /\s+(?:and|or)\s+/i.test(expected) || expected.includes(",")) {
      return null;
    }
    return expected;
  };
  const roleGoneMatch = raw.match(roleLabelGonePattern);
  if (roleGoneMatch) {
    const expected = elementNameFrom(roleGoneMatch[1]);
    return expected ? { kind: "element_absent", expected } : null;
  }
  for (const pattern of [roleFirstPattern, labelFirstPattern]) {
    const match = raw.match(pattern);
    if (!match) continue;
    const expected = elementNameFrom(match[1]);
    if (!expected) continue;
    const enabled =
      /\b(?:is|are|should be|must be|remains?|stays?)\s+(?:still\s+)?(?:enabled|clickable|usable)\b/i.test(
        raw,
      ) || /\bvisible and enabled\b/i.test(raw);
    return { kind: enabled ? "element_enabled" : "element_visible", expected };
  }
  const dialogMatch = raw.match(dialogPattern);
  if (dialogMatch) {
    const expected = quoted ? cleanQuoted(quoted) : "";
    if (negative.test(raw)) return null;
    return { kind: "dialog_visible", expected };
  }
  const elementMatch = raw.match(elementPattern);
  if (elementMatch) {
    const expected = valueFrom(elementMatch[1]);
    return expected
      ? { kind: negative.test(raw) ? "text_absent" : "element_visible", expected }
      : null;
  }
  if (negative.test(raw)) {
    const textMatch =
      raw.match(
        /^(?:the\s+)?(?:visible\s+)?(?:text|message|heading|label|caption|copy)\s+(?:saying\s+|reading\s+)?(.+?)\s+(?:is|should be|must be)\s+(?:not visible|absent|hidden|not shown)$/i,
      ) ??
      raw.match(
        /^(?:the\s+)?(?:page|screen|view)\s+(?:does not|doesn't|should not|must not)\s+(?:contain|show|display|list)\s+(.+)$/i,
      ) ??
      raw.match(/^(.+?)\s+(?:is|should be|must be)\s+(?:not visible|absent|hidden)$/i);
    if (textMatch) {
      const expected = valueFrom(textMatch[1]);
      return expected ? { kind: "text_absent", expected } : null;
    }
    return null;
  }
  const textContainsPattern =
    /^(?:the\s+)?(?:visible\s+)?(?:error\s+)?(?:page\s+)?(?:text|message|heading|label|caption|copy|body)\b.*?\b(?:contains|includes|shows|displays|says|reads)\s+(.+)$/i;
  const textContains = raw.match(textContainsPattern);
  if (textContains) {
    const expected = valueFrom(textContains[1]);
    return expected ? { kind: "text_visible", expected } : null;
  }
  const textLead = raw.match(textLeadPattern);
  if (textLead) {
    const expected = valueFrom(textLead[1]);
    return expected ? { kind: "text_visible", expected } : null;
  }
  const show = raw.match(showPattern);
  if (show) {
    const expected = valueFrom(show[1]);
    if (!expected) return null;
    return {
      kind: looksLikeElementId(expected) ? "element_visible" : "text_visible",
      expected,
    };
  }
  const visibleTail = raw.match(visibleTailPattern);
  if (visibleTail) {
    const expected = valueFrom(visibleTail[1]);
    if (!expected) return null;
    // A slug such as "login-button" names a control; checking it as page text
    // can never pass and turns a correct page into a false defect.
    return {
      kind: looksLikeElementId(expected) ? "element_visible" : "text_visible",
      expected,
    };
  }
  if (quoted) {
    // The quoted fallback is only for requirements that explicitly talk about
    // on-screen text. Anything else (a page state, an element, a URL, an
    // attribute) must be skipped: turning it into a text check turns a correct
    // page into a false defect.
    const aboutText =
      /\b(?:text|message|error|heading|label|caption|copy|content|notice|banner|toast|tooltip)\b/i.test(
        raw,
      );
    if (!aboutText) return null;
    if (
      /\b(?:data-testid|data-test|data-cy|data-qa|attribute|selector|xpath|class|dom|element|input|button|field|control)\b|\[[^\]]+\]/i.test(
        raw,
      )
    ) {
      return null;
    }
    return { kind: "text_visible", expected: cleanQuoted(quoted) };
  }
  return null;
}

function requirementSpecs(goal: QaGoalInput): Array<{
  requirement: string;
  kind: string;
  expected: string;
}> {
  return goal.verification.flatMap((requirement) => {
    const parsed = parseRequirement(requirement);
    return parsed
      ? [{ requirement, kind: parsed.kind, expected: parsed.expected }]
      : [];
  });
}

/**
 * The planner may attach a requirement without knowing the right assertion.
 * Whenever a harness-owned spec exists for that requirement, its kind and
 * expected literal win so a model cannot turn "element is absent" into a
 * visible-text check.
 */
function withRequirementSpec<
  T extends { requirement: string; kind: string; expected: string; ref?: string },
>(assertion: T, specs: Array<{ requirement: string; kind: string; expected: string }>): T {
  const spec = specs.find(
    (item) => normalizeText(item.requirement) === normalizeText(assertion.requirement),
  );
  if (!spec) return assertion;
  return {
    ...assertion,
    kind: spec.kind,
    expected: spec.expected,
    ref: spec.kind.startsWith("element_") ? undefined : assertion.ref,
  };
}

export function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model reply contained no JSON object.");
  return JSON.parse(trimmed.slice(start, end + 1));
}

function parsePayload(body: string): string {
  const trimmed = body.trim();
  if (trimmed.startsWith("data:")) {
    let content = "";
    for (const line of body.split(/\r?\n/)) {
      const value = line.trim();
      if (!value.startsWith("data:")) continue;
      const data = value.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const event = JSON.parse(data) as {
          choices?: Array<{ message?: { content?: unknown }; delta?: { content?: unknown } }>;
        };
        const direct =
          event.choices?.[0]?.message?.content ?? event.choices?.[0]?.delta?.content;
        if (typeof direct === "string") content += direct;
      } catch {
        // Ignore keep-alive frames.
      }
    }
    return content;
  }
  const payload = JSON.parse(trimmed) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const direct = payload.choices?.[0]?.message?.content;
  return typeof direct === "string" ? direct : "";
}

export async function callLlm(
  llm: { apiKey: string; baseUrl: string; model: string } | null,
  messages: Array<{ role: "system" | "user"; content: string }>,
  maxTokens = 900,
): Promise<string> {
  if (!llm) throw new Error("No AI provider is configured for the planner.");
  const url = `${llm.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${llm.apiKey}`,
        },
        body: JSON.stringify({
          model: llm.model,
          temperature: 0.1,
          max_tokens: maxTokens,
          stream: false,
          messages,
        }),
        signal: controller.signal,
      });
      const body = await response.text();
      if (!response.ok) {
        throw new Error(`AI provider returned ${response.status}: ${body.slice(0, 240)}`);
      }
      const content = parsePayload(body).trim();
      if (!content) throw new Error("AI provider returned an empty reply.");
      return content;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 800));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(
    `Planner request failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

async function callModel(
  job: QaAgentJob,
  messages: Array<{ role: "system" | "user"; content: string }>,
): Promise<string> {
  return callLlm(job.llm, messages);
}

export async function observe(page: Page): Promise<PageObservation> {
  const raw = (await page.evaluate(OBSERVE_SCRIPT)) as {
    url: string;
    title: string;
    text: string;
    headings: string[];
    elements: ElementDescriptor[];
    dialogs: string[];
    hasPassword: boolean;
  };
  return {
    ...raw,
    text: compact(raw.text, MAX_OBSERVATION_TEXT),
  };
}

function resolveFromObservation(
  page: Page,
  observation: PageObservation,
  ref: string | undefined,
) {
  const descriptor = observation.elements.find((element) => element.ref === ref);
  if (!descriptor) return null;
  const candidates = [];
  if (descriptor.selector) candidates.push(page.locator(descriptor.selector));
  if (
    descriptor.role &&
    descriptor.role !== "generic" &&
    descriptor.name &&
    ["button", "link", "textbox", "searchbox", "checkbox", "radio", "combobox", "tab", "menuitem"].includes(
      descriptor.role,
    )
  ) {
    candidates.push(page.getByRole(descriptor.role as never, { name: descriptor.name }));
  }
  if (descriptor.name) candidates.push(page.getByText(descriptor.name, { exact: false }));
  return { descriptor, candidates };
}

export async function locate(
  page: Page,
  observation: PageObservation,
  ref: string | undefined,
) {
  const resolved = resolveFromObservation(page, observation, ref);
  if (!resolved) return null;
  for (const candidate of resolved.candidates) {
    try {
      const locator = candidate.first();
      if ((await locator.count()) > 0) return { locator, descriptor: resolved.descriptor };
    } catch {
      // Try the next strategy.
    }
  }
  return null;
}

interface EvaluationResult {
  kind: string;
  expected: string;
  requirement: string;
  ref?: string;
  met: boolean;
  detail: string;
  evaluated: boolean;
}

async function evaluateAssertion(
  page: Page,
  observation: PageObservation,
  assertion: { kind: string; expected: string; requirement: string; ref?: string },
): Promise<EvaluationResult> {
  const base = {
    kind: assertion.kind,
    expected: assertion.expected,
    requirement: assertion.requirement,
    ref: assertion.ref,
  };
  if (!ASSERTION_KINDS.has(assertion.kind)) {
    return { ...base, met: false, evaluated: false, detail: `Unsupported assertion kind "${assertion.kind}".` };
  }
  try {
    if (assertion.kind === "text_visible") {
      const body = await page.locator("body").innerText().catch(() => "");
      const dialogs = observation.dialogs.join(" ");
      const haystack = normalizeText(`${body} ${dialogs}`);
      const needle = normalizeText(assertion.expected);
      const met = needle.length > 0 && haystack.includes(needle);
      return {
        ...base,
        met,
        evaluated: true,
        detail: met
          ? `Visible page text contains "${assertion.expected}".`
          : `Visible page text does not contain "${assertion.expected}".`,
      };
    }
    if (assertion.kind === "text_absent") {
      const body = await page.locator("body").innerText().catch(() => "");
      const met = !normalizeText(body).includes(normalizeText(assertion.expected));
      return {
        ...base,
        met,
        evaluated: true,
        detail: met
          ? `Page text does not contain "${assertion.expected}".`
          : `Page text still contains "${assertion.expected}".`,
      };
    }
    if (assertion.kind === "url_contains") {
      const met = urlLiteralMatched(page.url(), assertion.expected);
      return {
        ...base,
        met,
        evaluated: true,
        detail: `Current URL is ${page.url()}.`,
      };
    }
    if (assertion.kind === "url_not_contains") {
      const met = !urlLiteralMatched(page.url(), assertion.expected);
      return {
        ...base,
        met,
        evaluated: true,
        detail: met
          ? `Current URL does not contain "${assertion.expected}".`
          : `Current URL still contains "${assertion.expected}".`,
      };
    }
    if (assertion.kind === "url_not_equals") {
      const met = comparableUrl(page.url()) !== comparableUrl(assertion.expected);
      return {
        ...base,
        met,
        evaluated: true,
        detail: met
          ? `Current URL is not "${assertion.expected}".`
          : `Current URL is still "${assertion.expected}".`,
      };
    }
    if (assertion.kind === "title_contains") {
      const title = await page.title();
      const met = normalizeText(title).includes(normalizeText(assertion.expected));
      return {
        ...base,
        met,
        evaluated: true,
        detail: `Page title is "${title}".`,
      };
    }
    if (assertion.kind === "dialog_visible") {
      const dialogs = page.getByRole("dialog");
      const count = await dialogs.count();
      let met = false;
      let detail = "No visible dialog was found.";
      for (let index = 0; index < count; index += 1) {
        const dialog = dialogs.nth(index);
        if (!(await dialog.isVisible().catch(() => false))) continue;
        if (!assertion.expected) {
          met = true;
          detail = "A visible dialog is present.";
          break;
        }
        const text = await dialog.innerText().catch(() => "");
        if (normalizeText(text).includes(normalizeText(assertion.expected))) {
          met = true;
          detail = `A visible dialog contains "${assertion.expected}".`;
          break;
        }
        detail = `A dialog is visible but does not contain "${assertion.expected}".`;
      }
      return { ...base, met, evaluated: true, detail };
    }
    const descriptor =
      (assertion.ref
        ? observation.elements.find((element) => element.ref === assertion.ref)
        : undefined) ??
      observation.elements.find((element) => {
        const needle = normalizeText(assertion.expected);
        return (
          (element.testId
            ? normalizeText(element.testId) === needle
            : false) || normalizeText(element.name) === needle
        );
      });
    if (!descriptor) {
      if (assertion.kind === "element_absent") {
        return {
          ...base,
          met: true,
          evaluated: true,
          detail: `No element "${assertion.expected}" is present.`,
        };
      }
      return {
        ...base,
        met: false,
        evaluated: false,
        detail: `Element "${assertion.expected}" could not be found on the current page.`,
      };
    }
    const located = await locate(page, observation, descriptor.ref);
    const visible = located
      ? await located.locator.isVisible().catch(() => false)
      : false;
    if (assertion.kind === "element_absent") {
      return {
        ...base,
        met: !visible,
        evaluated: true,
        detail: visible
          ? `Element "${descriptor.name}" is still visible.`
          : `Element "${descriptor.name}" is not visible.`,
      };
    }
    if (!located) {
      return {
        ...base,
        met: false,
        evaluated: false,
        detail: `Element "${descriptor.name}" could not be located on the current page.`,
      };
    }
    if (assertion.kind === "element_enabled") {
      const enabled = await located.locator.isEnabled().catch(() => false);
      return {
        ...base,
        met: visible && enabled,
        evaluated: true,
        detail:
          visible && enabled
            ? `Element "${located.descriptor.name}" is visible and enabled.`
            : `Element "${located.descriptor.name}" is ${visible ? "visible but disabled" : "not visible"}.`,
      };
    }
    return {
      ...base,
      met: visible,
      evaluated: true,
      detail: visible
        ? `Element "${located.descriptor.name}" is visible.`
        : `Element "${located.descriptor.name}" is present but not visible.`,
    };
  } catch (error) {
    return {
      ...base,
      met: false,
      evaluated: false,
      detail: `Assertion could not be evaluated: ${
        error instanceof Error ? error.message.slice(0, 300) : String(error)
      }`,
    };
  }
}

function requirementsCovered(
  requirements: string[],
  assertions: EvaluationResult[],
): Set<string> {
  const covered = new Set<string>();
  for (const requirement of requirements) {
    const key = normalizeText(requirement);
    for (const assertion of assertions) {
      const claim = normalizeText(assertion.requirement);
      if (!claim) continue;
      if (key.includes(claim) || claim.includes(key)) {
        covered.add(requirement);
        break;
      }
    }
  }
  return covered;
}

interface VerdictInput {
  requirements: string[];
  assertions: EvaluationResult[];
  blockedReason?: string;
  canceled: boolean;
  steps: number;
}

function decideVerdict(input: VerdictInput): QaVerdict {
  const { assertions } = input;
  if (input.canceled && input.steps === 0) return "not_run";
  if (input.blockedReason) return "blocked";
  if (assertions.length === 0) return "cannot_verify";
  const evaluated = assertions.filter((item) => item.evaluated);
  if (evaluated.length === 0) return "cannot_verify";
  const failed = evaluated.filter((item) => !item.met);
  if (failed.length > 0) return "bugs_found";
  const covered = requirementsCovered(input.requirements, evaluated);
  if (covered.size < input.requirements.length) return "partially_verified";
  return "fully_verified";
}

function confidenceFor(verdict: QaVerdict): number {
  switch (verdict) {
    case "fully_verified":
      return 0.9;
    case "bugs_found":
      return 0.8;
    case "partially_verified":
      return 0.6;
    case "blocked":
      return 0.5;
    case "cannot_verify":
      return 0.3;
    case "not_run":
      return 0;
  }
}

function plannerPrompt(
  job: QaAgentJob,
  goal: QaGoalInput,
  page: QaPageInput | undefined,
  observation: PageObservation,
  history: string[],
  step: number,
): string {
  const elements = observation.elements
    .slice(0, MAX_ELEMENTS)
    .map(
      (element) =>
        `${element.ref} · ${element.role} · "${element.name}"${element.href ? ` → ${element.href}` : ""}${element.disabled ? " (disabled)" : ""}`,
    )
    .join("\n");
  return [
    `APPLICATION: ${job.testName} (${job.baseUrl})`,
    `ENVIRONMENT: ${job.environment}`,
    "",
    `GOAL: ${goal.title}`,
    `DESCRIPTION: ${goal.description}`,
    goal.preconditions ? `PRECONDITIONS: ${goal.preconditions}` : "",
    `EXPECTED OUTCOME: ${goal.expectedOutcome}`,
    "VERIFICATION REQUIREMENTS:",
    ...goal.verification.map((item, index) => `${index + 1}. ${item}`),
    "",
    "DETERMINISTIC CHECKS (the harness owns kind and expected value):",
    ...requirementSpecs(goal).map(
      (spec, index) =>
        `${index + 1}. ${spec.requirement} → ${spec.kind} "${spec.expected}"`,
    ),
    ...(requirementSpecs(goal).length === 0
      ? [
          "No requirement has a harness-owned check. Choose the closest assertion kind and copy the exact expected literal from the page.",
        ]
      : []),
    "",
    `KNOWLEDGE GRAPH PAGES: ${job.pages.map((item) => `${item.path} (${item.pageType})`).join(", ") || "(none)"}`,
    page ? `START PAGE HINT: ${page.path} · ${page.summary}` : "",
    "",
    `CURRENT PAGE: ${observation.url}`,
    `TITLE: ${observation.title}`,
    observation.dialogs.length > 0
      ? `VISIBLE DIALOGS:\n${observation.dialogs.join("\n")}`
      : "",
    `HEADINGS: ${observation.headings.join(" | ") || "(none)"}`,
    "",
    "INTERACTIVE ELEMENTS (choose one ref):",
    elements || "(none)",
    "",
    "VISIBLE TEXT:",
    compact(observation.text, 1400),
    "",
    history.length > 0 ? "ACTIONS ALREADY TAKEN:" : "",
    ...history.map((line) => `- ${line}`),
    "",
    `STEP ${step} of ${MAX_STEPS}. Reply with one JSON object only.`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

const SYSTEM_PROMPT = `You are a UI testing agent driving a real browser through a closed action schema.
You do not see screenshots. You reason from the observed page structure.

Reply with exactly one JSON object and no prose:
{
  "action": "goto" | "click" | "fill" | "press" | "select" | "check" | "wait" | "finish",
  "ref": "e3",
  "value": "text to type or option label",
  "url": "/relative-or-allowed-url",
  "key": "Enter",
  "reasoning": "why this action advances the goal",
  "assertions": [{"kind": "text_visible" | "text_absent" | "url_contains" | "url_not_contains" | "url_not_equals" | "title_contains" | "element_visible" | "element_enabled" | "element_absent" | "dialog_visible", "expected": "literal value", "requirement": "exact requirement text being verified", "ref": "e3"}],
  "done": false,
  "summary": "short factual summary"
}

Rules:
- Rule: a requirement that mentions a data-test id becomes an element check (visible, enabled, or absent); a requirement that mentions an attribute value cannot be checked and must be skipped.
- Take one action at a time. You may attach assertions to any action; they are evaluated mechanically in the live browser right after the action.
- Quote one of the goal's verification requirements in "requirement". When the harness lists a deterministic check for it, your kind/expected are ignored. When it is not listed, supply a valid kind and the exact expected literal copied from the observed page; it is still checked mechanically.
- Only attach an assertion when the current page can actually show the fact described by the requirement.
- Use action "finish" when the goal is complete, blocked, or no productive action remains. Include "done": true and a factual "summary".
- Never invent element refs. Only use refs from INTERACTIVE ELEMENTS.
- Never fill password fields when credentials are managed by the harness; the harness applies them.
- When no credentials are configured, you may type into password fields to test login and masking behavior.
- Never navigate outside the application's allowed domain.
- Never perform destructive or financial actions (delete, purchase, pay, transfer, withdraw, publish) unless the goal explicitly asks for it.
- Do not assume success. If the page does not provide the expected evidence, finish and explain what is missing.`;

async function plan(
  job: QaAgentJob,
  goal: QaGoalInput,
  page: QaPageInput | undefined,
  observation: PageObservation,
  history: string[],
  step: number,
): Promise<ActionPlan> {
  let content = "";
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    content = await callModel(job, [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: plannerPrompt(job, goal, page, observation, history, step),
      },
      ...(attempt > 0
        ? [
            {
              role: "user" as const,
              content: [
                "Your previous reply could not be parsed as actions JSON:",
                lastError instanceof Error ? lastError.message : String(lastError),
                "",
                "Previous reply:",
                content.slice(0, 1200),
                "",
                "Reply again with exactly one valid JSON object. Escape quotes and newlines inside strings; do not add prose or markdown fences.",
              ].join("\n"),
            },
          ]
        : []),
    ]);
    try {
      return parseActionPlan(content, job, goal);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Planner did not return a valid action plan.");
}

function parseActionPlan(
  content: string,
  job: QaAgentJob,
  goal: QaGoalInput,
): ActionPlan {
  const parsed = extractJson(content) as Record<string, unknown>;
  const action = typeof parsed.action === "string" ? parsed.action : "";
  const allowed = new Set([
    "goto",
    "click",
    "fill",
    "press",
    "select",
    "check",
    "wait",
    "finish",
  ]);
  if (!allowed.has(action)) {
    throw new Error(`Planner returned unsupported action "${action}".`);
  }
  const specs = requirementSpecs(goal);
  const specFor = (requirement: string) => {
    const key = normalizeText(requirement);
    return specs.find((spec) => {
      const candidate = normalizeText(spec.requirement);
      return candidate === key || candidate.includes(key) || key.includes(candidate);
    });
  };
  const seenRequirements = new Set<string>();
  const assertions: NonNullable<ActionPlan["assertions"]> = Array.isArray(
    parsed.assertions,
  )
    ? parsed.assertions
        .flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const record = item as Record<string, unknown>;
          const requirement =
            typeof record.requirement === "string" ? record.requirement : "";
          if (!requirement.trim()) return [];
          const spec = specFor(requirement.trim());
          const modelKind =
            typeof record.kind === "string" && ASSERTION_KINDS.has(record.kind)
              ? record.kind
              : null;
          const modelExpected =
            typeof record.expected === "string" ? record.expected.trim() : "";
          if (!spec && !(modelKind && modelExpected)) return [];
          const key = normalizeText(spec?.requirement ?? requirement.trim());
          if (seenRequirements.has(key)) return [];
          seenRequirements.add(key);
          return [
            {
              kind: spec?.kind ?? modelKind!,
              expected: redactText(spec?.expected ?? modelExpected, job.credentials).slice(0, 300),
              requirement: spec?.requirement ?? requirement.trim(),
              ref: typeof record.ref === "string" ? record.ref : undefined,
            },
          ];
        })
        .slice(0, 6)
    : [];
  return {
    action: action as ActionPlan["action"],
    ref: typeof parsed.ref === "string" ? parsed.ref : undefined,
    value: typeof parsed.value === "string" ? parsed.value : undefined,
    url: typeof parsed.url === "string" ? parsed.url : undefined,
    key: typeof parsed.key === "string" ? parsed.key : undefined,
    reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : undefined,
    assertions,
    done: parsed.done === true,
    summary: typeof parsed.summary === "string" ? parsed.summary : undefined,
  };
}

function guardedTarget(goal: QaGoalInput, name: string): string | undefined {
  const match = GUARDED_RE.exec(name);
  if (!match) return undefined;
  const goalText = `${goal.title} ${goal.description} ${goal.expectedOutcome}`.toLowerCase();
  const words = match[0]
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length >= 4);
  const authorized =
    goalText.includes(match[1]?.toLowerCase() ?? "") ||
    words.some((word) => goalText.includes(word));
  if (authorized) return undefined;
  return `Refused to activate "${name}" because it looks destructive or financial and the goal does not authorize it.`;
}

async function screenshot(
  page: Page,
  artifactsDir: string,
  job: QaAgentJob,
  goal: QaGoalInput,
  label: string,
  credentials: WebCredentials | null,
): Promise<string | undefined> {
  try {
    await scrubCredentials(page, credentials);
    const relative = `${job.artifactKey}/screenshots/${goal.goalId}-${label}.png`;
    await page.screenshot({
      path: path.join(artifactsDir, relative),
      fullPage: true,
    });
    return relative;
  } catch {
    return undefined;
  }
}

interface GoalExecutionState {
  assertions: EvaluationResult[];
  history: string[];
  steps: number;
  blockedReason?: string;
  canceled: boolean;
  timedOut: boolean;
}

async function executeGoal(
  context: BrowserContext,
  job: QaAgentJob,
  goal: QaGoalInput,
  sink: QaAgentSink,
  artifactsDir: string,
): Promise<QaResultPayload> {
  const started = Date.now();
  await sink.markRunning(goal.goalId);
  const state: GoalExecutionState = {
    assertions: [],
    history: [],
    steps: 0,
    canceled: false,
    timedOut: false,
  };
  const specs = requirementSpecs(goal);

  const page = await context.newPage();
  const live = await startLiveView(page, {
    executionId: job.executionId,
    goalId: goal.goalId,
    title: goal.title,
  });
  const consoleErrors: string[] = [];
  const networkFailures: string[] = [];
  const pageLog: string[] = [];

  const onConsole = (message: { type: () => string; text: () => string }) => {
    if (message.type() === "error" && consoleErrors.length < 30) {
      consoleErrors.push(redactText(message.text().slice(0, 600), job.credentials));
    }
  };
  const onFailed = (request: { url: () => string; failure: () => { errorText?: string } | null }) => {
    if (networkFailures.length >= 30) return;
    const text = `${request.url()} ${request.failure()?.errorText ?? "failed"}`;
    networkFailures.push(redactText(text.slice(0, 600), job.credentials));
  };
  const onResponse = (response: { status: () => number; url: () => string }) => {
    if (response.status() < 500 || networkFailures.length >= 30) return;
    networkFailures.push(
      redactText(`${response.url()} HTTP ${response.status()}`.slice(0, 600), job.credentials),
    );
  };
  page.on("console", onConsole as never);
  page.on("requestfailed", onFailed as never);
  page.on("response", onResponse as never);

  const startPage =
    job.pages.find((item) => goal.relatedPages.includes(item.path)) ??
    job.pages.find((item) => item.pageType === "home") ??
    job.pages[0];
  const startUrl = startPage
    ? resolveUrl(startPage.url, job.baseUrl)
    : job.baseUrl;
  const deadline = started + Math.max(90_000, Math.min(job.scope.sessionTimeoutSec * 1000, 180_000));

  const record = async (step: QaStepInput) => {
    pageLog.push(
      `${step.phase}: ${step.action ?? ""}${step.target ? ` ${step.target}` : ""}${
        step.result ? ` → ${step.result}` : ""
      }`.trim(),
    );
    await sink.recordStep(step).catch(() => undefined);
  };

  let evidence: QaResultPayload["evidence"] = [];
  let finalUrl = startUrl;
  try {
    if (!isAllowedUrl(startUrl, job.scope)) {
      state.blockedReason = `Start URL ${startUrl} is outside the allowed domain.`;
    } else if (!startPage) {
      state.blockedReason =
        "The knowledge graph has no non-stale page for this goal. Re-explore the application first.";
    }

    if (!state.blockedReason) {
      const response = await page.goto(startUrl, {
        waitUntil: "domcontentloaded",
        timeout: Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
      });
      const status = response?.status();
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
      await record({
        goalId: goal.goalId,
        index: state.steps++,
        phase: "observe",
        action: "goto",
        target: startPage?.path,
        url: page.url(),
        result: `HTTP ${status ?? "unknown"}; title "${await page.title()}"`,
      });
      if (status && status >= 500) {
        state.blockedReason = `The start page returned HTTP ${status}.`;
      }
    }

    while (!state.blockedReason && !state.timedOut) {
      if (Date.now() > deadline) {
        state.timedOut = true;
        break;
      }
      if (await sink.isCanceled()) {
        state.canceled = true;
        break;
      }
      if (state.steps >= MAX_STEPS) break;

      const observation = await observe(page);
      const observationText = compact(
        `${observation.title} | ${observation.headings.join(" | ")}\n${observation.text}`,
        900,
      );
      await record({
        goalId: goal.goalId,
        index: state.steps++,
        phase: "observe",
        url: observation.url,
        observation: redactText(observationText, job.credentials),
      });

      if (job.agentMode === "heuristic") {
        state.blockedReason =
          "No AI provider is configured, so the planner cannot decide actions or verification for this goal.";
        break;
      }

      let action: ActionPlan;
      try {
        action = await plan(
          job,
          goal,
          job.pages.find((item) => observation.url.startsWith(item.url)),
          observation,
          state.history,
          state.steps,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await record({
          goalId: goal.goalId,
          index: state.steps++,
          phase: "plan",
          result: `Planner error: ${message}`,
          url: observation.url,
        });
        state.blockedReason = `The planner could not produce an action: ${message}`;
        break;
      }

      await record({
        goalId: goal.goalId,
        index: state.steps++,
        phase: "plan",
        action: action.action,
        target: action.ref ?? action.url,
        reasoning: redactText(action.reasoning ?? "", job.credentials),
        url: observation.url,
      });

      if (action.action === "finish" || action.done) {
        const finished: EvaluationResult[] = [];
        for (const assertion of action.assertions ?? []) {
          const merged = withRequirementSpec(assertion, specs);
          finished.push(
            await evaluateAssertion(page, observation, {
              ...merged,
              expected: redactText(merged.expected, job.credentials),
            }),
          );
        }
        const coveredKeys = new Set(
          [...state.assertions, ...finished].map((item) =>
            normalizeText(item.requirement),
          ),
        );
        for (const spec of specs) {
          if (coveredKeys.has(normalizeText(spec.requirement))) continue;
          finished.push(
            await evaluateAssertion(page, observation, {
              kind: spec.kind,
              expected: redactText(spec.expected, job.credentials),
              requirement: spec.requirement,
            }),
          );
        }
        state.assertions.push(...finished);
        if (finished.length > 0) {
          await record({
            goalId: goal.goalId,
            index: state.steps++,
            phase: "verify",
            action: "finish",
            result: finished
              .map(
                (item) =>
                  `${item.met ? "PASS" : item.evaluated ? "FAIL" : "UNVERIFIED"} ${item.kind} "${item.expected}" — ${item.detail}`,
              )
              .join("\n"),
            url: observation.url,
          });
        }
        state.history.push(`finish: ${action.summary ?? "agent finished"}`);
        break;
      }

      let acted = false;
      let actionResult = "";
      try {
        acted = await performAction(
          page,
          observation,
          action,
          job,
          goal,
          state,
          record,
        );
        actionResult = acted ? "action executed" : "action rejected";
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        actionResult = `action failed: ${message.slice(0, 300)}`;
      }

      const after = await observe(page);
      const evaluated: EvaluationResult[] = [];
      for (const assertion of action.assertions ?? []) {
        const merged = withRequirementSpec(assertion, specs);
        evaluated.push(
          await evaluateAssertion(page, after, {
            ...merged,
            expected: redactText(merged.expected, job.credentials),
          }),
        );
      }
      state.assertions.push(...evaluated);

      const assertionSummary =
        evaluated.length === 0
          ? ""
          : ` | ${evaluated.filter((item) => item.met).length}/${evaluated.length} assertion(s) met`;
      await record({
        goalId: goal.goalId,
        index: state.steps++,
        phase: "verify",
        action: action.action,
        target: observation.elements.find((item) => item.ref === action.ref)?.name,
        result: `${actionResult}${assertionSummary}`,
        url: after.url,
        observation: evaluated.length
          ? evaluated
              .map(
                (item) =>
                  `${item.met ? "PASS" : item.evaluated ? "FAIL" : "UNVERIFIED"} ${item.kind} "${item.expected}" — ${item.detail}`,
              )
              .join("\n")
          : undefined,
      });

      state.history.push(
        `${action.action}${action.ref ? ` ${observation.elements.find((item) => item.ref === action.ref)?.name ?? action.ref}` : ""}${
          action.value ? " [value set]" : ""
        } → ${actionResult}${assertionSummary}${after.url !== observation.url ? ` (now ${after.url})` : ""}`,
      );
      if (!acted && /failed/.test(actionResult)) {
        // Two consecutive failures end the run rather than looping.
        if (state.history.slice(-2).every((line) => /action failed/.test(line))) {
          state.blockedReason =
            "Repeated browser action failures prevented further progress.";
        }
      }
    }

    if (state.canceled) {
      state.blockedReason = state.blockedReason ?? "Execution was canceled by a human.";
    }
    if (state.timedOut) {
      state.blockedReason =
        state.blockedReason ?? "The goal exceeded its execution time budget.";
    }
  } catch (error) {
    state.blockedReason =
      state.blockedReason ??
      `Browser execution error: ${error instanceof Error ? error.message.slice(0, 400) : String(error)}`;
  } finally {
    finalUrl = page.url();
    const label = state.assertions.some((item) => !item.met) ? "final-failure" : "final";
    const shot = await screenshot(page, artifactsDir, job, goal, label, job.credentials);
    if (shot) {
      evidence = [
        { kind: "screenshot", path: shot, label: `Final state for "${goal.title}"` },
      ];
    }
    await live.stop();
  }

  const verdict = decideVerdict({
    requirements: goal.verification,
    assertions: state.assertions,
    blockedReason: state.blockedReason,
    canceled: state.canceled,
    steps: state.steps,
  });
  const covered = requirementsCovered(goal.verification, state.assertions);
  const failed = state.assertions.filter((item) => item.evaluated && !item.met);
  const unverified = state.assertions.filter((item) => !item.evaluated);
  const verification = goal.verification.map((requirement) => {
    const matching = state.assertions.filter((item) => {
      const claim = normalizeText(item.requirement);
      const key = normalizeText(requirement);
      return claim && (key.includes(claim) || claim.includes(key));
    });
    const definiteFailure = matching.find((item) => item.evaluated && !item.met);
    const met = matching.length > 0 && matching.every((item) => item.evaluated && item.met);
    return {
      requirement,
      met,
      detail: definiteFailure
        ? definiteFailure.detail
        : met
          ? "Verified by a mechanically evaluated assertion."
          : matching.length > 0
            ? "Assertion was proposed but could not be evaluated against the live page."
            : "No executed assertion verified this requirement.",
    };
  });

  const actualOutcome = compact(
    [
      `Final URL: ${finalUrl}`,
      failed.length > 0
        ? `Failed assertions: ${failed.map((item) => `${item.expected} (${item.detail})`).join("; ")}`
        : "",
      unverified.length > 0
        ? `Unverified assertions: ${unverified.map((item) => item.expected).join("; ")}`
        : "",
      state.blockedReason ? `Block: ${state.blockedReason}` : "",
      state.history.length > 0 ? `Actions: ${state.history.slice(-6).join(" • ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    3000,
  );

  const reasoning = compact(
    [
      state.blockedReason ? `Blocked: ${state.blockedReason}` : "",
      state.assertions.length === 0
        ? "No assertion was mechanically evaluated against the live page, so the goal cannot be counted as verified."
        : `${state.assertions.filter((item) => item.evaluated && item.met).length} of ${state.assertions.length} assertion(s) passed.`,
      covered.size < goal.verification.length
        ? `${goal.verification.length - covered.size} verification requirement(s) had no evaluated assertion.`
        : "Every verification requirement was covered by an evaluated assertion.",
      state.history.length > 0 ? `Last actions: ${state.history.slice(-4).join(" • ")}` : "",
    ]
      .filter(Boolean)
      .join(" "),
    4000,
  );

  const defect =
    verdict === "bugs_found"
      ? {
          title: `Goal failed: ${goal.title}`,
          description: [
            `Executed goal "${goal.title}" ended with failed assertions.`,
            ...failed.map((item) => `${item.expected}: ${item.detail}`),
          ].join("\n"),
          severity: (goal.priority === "critical"
            ? "critical"
            : goal.priority === "high"
              ? "high"
              : goal.priority === "low"
                ? "low"
                : "medium") as "critical" | "high" | "medium" | "low",
          expected: goal.expectedOutcome,
          actual: failed.map((item) => item.detail).join("; ").slice(0, 1000),
          stepsToReproduce: state.history.slice(0, 12),
        }
      : undefined;

  return {
    goalId: goal.goalId,
    verdict,
    reasoning,
    confidence: confidenceFor(verdict),
    actualOutcome,
    verification,
    assertions: state.assertions.map((item) => ({
      kind: item.kind,
      expected: item.expected,
      requirement: item.requirement,
      ref: item.ref,
      met: item.met,
      detail: item.detail,
    })),
    steps: state.steps,
    evidence,
    consoleErrors,
    networkFailures,
    durationMs: Date.now() - started,
    defect,
  };
}

async function performAction(
  page: Page,
  observation: PageObservation,
  action: ActionPlan,
  job: QaAgentJob,
  goal: QaGoalInput,
  state: GoalExecutionState,
  record: (step: QaStepInput) => Promise<void>,
): Promise<boolean> {
  if (action.action === "wait") {
    await page.waitForTimeout(Math.min(2500, Math.max(500, Number(action.value) || 800)));
    return true;
  }
  if (action.action === "goto") {
    const target = resolveUrl(action.url ?? job.baseUrl, job.baseUrl);
    if (!isAllowedUrl(target, job.scope)) {
      state.blockedReason = `Refused navigation outside the allowed domain: ${target}`;
      return false;
    }
    await page.goto(target, {
      waitUntil: "domcontentloaded",
      timeout: Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
    });
    await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
    return true;
  }

  const located = await locate(page, observation, action.ref);
  if (!located) {
    throw new Error(`Element ${action.ref ?? "(missing ref)"} is not present on the page.`);
  }
  const { locator, descriptor } = located;

  if (action.action === "click" || action.action === "check") {
    const guard = guardedTarget(goal, descriptor.name);
    if (guard) {
      state.blockedReason = guard;
      await record({
        goalId: goal.goalId,
        index: state.steps++,
        phase: "act",
        action: action.action,
        target: descriptor.name,
        result: guard,
        url: page.url(),
      });
      return false;
    }
    if (action.action === "check") await locator.check();
    else await locator.click();
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => undefined);
    return true;
  }

  if (action.action === "fill") {
    if (
      (descriptor.type === "password" || descriptor.role === "password") &&
      job.authType !== "none"
    ) {
      state.blockedReason =
        "The planner tried to type into a password field. Credentials are applied by the harness and never by the model.";
      return false;
    }
    const value = (action.value ?? "").slice(0, 500);
    if (!value) throw new Error("fill action had no value.");
    await locator.fill(value);
    return true;
  }

  if (action.action === "press") {
    await locator.press(action.key ?? action.value ?? "Enter");
    await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => undefined);
    return true;
  }

  if (action.action === "select") {
    const value = action.value ?? "";
    if (!value) throw new Error("select action had no option value.");
    await locator.selectOption({ label: value }).catch(async () => {
      await locator.selectOption(value);
    });
    return true;
  }

  return false;
}

function blockedPayload(
  goal: QaGoalInput,
  reason: string,
  detail: string,
): QaResultPayload {
  return {
    goalId: goal.goalId,
    verdict: "blocked",
    reasoning: reason,
    confidence: 0,
    actualOutcome: "Not executed. The prerequisite for this goal failed.",
    verification: goal.verification.map((requirement) => ({
      requirement,
      met: false,
      detail,
    })),
    assertions: [],
    steps: 0,
    evidence: [],
    consoleErrors: [],
    networkFailures: [],
    durationMs: 0,
  };
}

function notRunPayload(goal: QaGoalInput, reason: string): QaResultPayload {
  return {
    goalId: goal.goalId,
    verdict: "not_run",
    reasoning: reason,
    confidence: 0,
    actualOutcome: "Not run.",
    verification: goal.verification.map((requirement) => ({
      requirement,
      met: false,
      detail: reason,
    })),
    assertions: [],
    steps: 0,
    evidence: [],
    consoleErrors: [],
    networkFailures: [],
    durationMs: 0,
  };
}

async function forEachConcurrent<T>(
  items: T[],
  limit: number,
  run: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const size = Math.max(1, Math.min(limit, items.length));
  let cursor = 0;
  const workers = Array.from({ length: size }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await run(items[index], index);
    }
  });
  await Promise.all(workers);
}

export async function runQaAgent(
  job: QaAgentJob,
  options: {
    artifactsDir: string;
    sink: QaAgentSink;
    concurrency?: number;
    recordVideo?: boolean;
  },
): Promise<{ canceled: boolean; results: QaResultPayload[] }> {
  const dir = path.join(options.artifactsDir, job.artifactKey);
  await mkdir(path.join(dir, "screenshots"), { recursive: true });
  if (options.recordVideo !== false) {
    await mkdir(path.join(dir, "videos"), { recursive: true });
  }

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 2, 4));
  const browser = await chromium.launch({ headless: true });
  const results: Array<QaResultPayload | undefined> = new Array(job.goals.length);
  let canceled = false;

  const save = async (index: number, payload: QaResultPayload) => {
    results[index] = payload;
    await options.sink.saveResult(payload).catch(() => undefined);
  };

  try {
    let authBlocked: string | undefined;
    let storageState: WebStorageState | undefined;

    if (job.authType !== "none") {
      const bootstrap = await createWebContext(browser, job);
      try {
        const login = await performLogin(bootstrap, job, options.sink.log);
        await login.page.close().catch(() => undefined);
        if (!login.succeeded) {
          authBlocked =
            login.limitation ??
            "Authentication did not succeed, so authenticated goals are blocked.";
          options.sink.log(`[qa] ${authBlocked}`);
        } else {
          storageState = await bootstrap.storageState();
          options.sink.log("[qa] authenticated session established.");
        }
      } finally {
        await bootstrap.close().catch(() => undefined);
      }
    }

    if (authBlocked) {
      for (const [index, goal] of job.goals.entries()) {
        await save(
          index,
          blockedPayload(
            goal,
            `Blocked by authentication: ${authBlocked}`,
            "Authentication prerequisite failed.",
          ),
        );
      }
      return {
        canceled: false,
        results: results as QaResultPayload[],
      };
    }

    options.sink.log(
      `[qa] running ${job.goals.length} goal(s) with concurrency ${Math.min(
        concurrency,
        job.goals.length,
      )}`,
    );

    await forEachConcurrent(job.goals, concurrency, async (goal, index) => {
      if (canceled) return;
      if (await options.sink.isCanceled()) {
        canceled = true;
        return;
      }
      options.sink.log(
        `[qa] goal ${index + 1}/${job.goals.length}: ${goal.title}`,
      );
      const videoDir = path.join(dir, "videos", goal.goalId);
      if (options.recordVideo !== false) {
        await mkdir(videoDir, { recursive: true });
      }
      const context = await createWebContext(
        browser,
        job,
        storageState,
        options.recordVideo === false
          ? undefined
          : {
              recordVideo: {
                dir: videoDir,
                size: { width: 1280, height: 720 },
              },
            },
      );
      let payload: QaResultPayload;
      try {
        payload = await executeGoal(
          context,
          job,
          goal,
          options.sink,
          options.artifactsDir,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        payload = blockedPayload(
          goal,
          `Execution engine error: ${message.slice(0, 800)}`,
          "Execution engine error before verification.",
        );
      }
      const videos =
        options.recordVideo === false
          ? []
          : context
              .pages()
              .map((page) => page.video())
              .filter((video) => video !== null);
      await context.close().catch(() => undefined);
      if (videos.length > 0) {
        const relative = `${job.artifactKey}/videos/${goal.goalId}.webm`;
        const target = path.join(options.artifactsDir, relative);
        try {
          const source = await videos[0].path();
          try {
            await rename(source, target);
          } catch {
            await videos[0].saveAs(target);
            await rm(source, { force: true });
          }
          payload.evidence = [
            ...payload.evidence,
            {
              kind: "video",
              path: relative,
              label: `Recording for "${goal.title}"`,
            },
          ];
        } catch (error) {
          options.sink.log(
            `[qa] could not save video for "${goal.title}": ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      await save(index, payload);
      options.sink.log(
        `[qa] ${goal.title} → ${payload.verdict} (${payload.assertions.length} assertion(s))`,
      );
    });

    for (const [index, goal] of job.goals.entries()) {
      if (results[index]) continue;
      await save(
        index,
        notRunPayload(
          goal,
          canceled
            ? "Execution was canceled by a human before this goal ran."
            : "The goal did not produce a result.",
        ),
      );
    }

    return {
      canceled,
      results: results as QaResultPayload[],
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}
