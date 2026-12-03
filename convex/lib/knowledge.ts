import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { QaPageType } from "./qaValidators";

export interface ObservedInput {
  label: string;
  type: string;
  name: string;
  required: boolean;
  placeholder?: string;
}

export interface ObservedPage {
  url: string;
  title: string;
  status: number;
  depth: number;
  accessible: boolean;
  note?: string;
  screenshot?: string;
  headings: string[];
  links: Array<{ text: string; href: string; external: boolean }>;
  buttons: string[];
  inputs: ObservedInput[];
  forms: Array<{
    action: string;
    method: string;
    fields: number;
    submitLabel?: string;
  }>;
  consoleErrors: number;
  networkFailures: number;
}

export interface KnowledgeInput {
  testId: Id<"webTests">;
  projectId: Id<"projects">;
  explorationId: Id<"webExplorations">;
  baseUrl: string;
  pages: ObservedPage[];
}

export function normalizePath(value: string): string {
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/\/+$/, "");
    return path || "/";
  } catch {
    return "/";
  }
}

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function pageText(page: ObservedPage): string {
  return [
    page.url,
    page.title,
    ...page.headings,
    ...page.buttons,
    ...page.inputs.map((input) => `${input.label} ${input.name}`),
  ]
    .join(" ")
    .toLowerCase();
}

export function classifyPage(page: ObservedPage): QaPageType {
  const path = normalizePath(page.url);
  const text = pageText(page);
  if (page.inputs.some((input) => input.type === "password")) return "auth";
  // Static hosts return 4xx for client-side routes while the app still renders
  // (SauceDemo /inventory.html). Only an empty response is a real error page.
  if (
    page.status >= 400 &&
    page.buttons.length === 0 &&
    page.inputs.length === 0 &&
    page.links.filter((link) => !link.external).length === 0
  ) {
    return "error";
  }
  if (path === "/") return "home";
  if (/\/(?:cart|bag|basket)\b/.test(path)) return "cart";
  if (/checkout|payment|billing/.test(text)) return "checkout";
  if (/(?:your|shopping)\s+cart|shopping bag|basket/.test(text)) {
    return "cart";
  }
  if (/sign in|log in|login|register|create account/.test(text)) return "auth";
  if (/dashboard|admin|overview|metrics|analytics/.test(text)) return "dashboard";
  if (/settings|preferences|profile/.test(text)) return "settings";
  if (page.inputs.some((input) => input.type === "search" || /search/i.test(`${input.label} ${input.name}`))) {
    return "search";
  }
  if (page.forms.length > 0 && page.inputs.length > 0) return "form";
  if (/product|item|course|article|listing|category|collection/.test(text)) {
    return /add to cart|buy now|details/.test(text) ? "detail" : "listing";
  }
  if (page.links.filter((link) => !link.external).length >= 5) return "listing";
  return "other";
}

export function pageSummary(page: ObservedPage): string {
  const heading = page.headings.slice(0, 3).join(" · ");
  const controls = page.buttons.slice(0, 4).join(", ");
  const fields = page.inputs.slice(0, 4).map((input) => input.label).join(", ");
  const parts = [
    heading || page.title || normalizePath(page.url),
    controls ? `Controls: ${controls}` : "",
    fields ? `Fields: ${fields}` : "",
    page.forms.length > 0 ? `${page.forms.length} form(s)` : "",
  ].filter(Boolean);
  return parts.join(". ").slice(0, 700);
}

interface ElementRow {
  ref: string;
  role: string;
  name: string;
  tag: string;
  type?: string;
  href?: string;
  required?: boolean;
}

function elementsForPage(page: ObservedPage): ElementRow[] {
  const elements: ElementRow[] = [];
  let index = 0;
  const push = (item: Omit<ElementRow, "ref">) => {
    if (!item.name.trim()) return;
    index += 1;
    elements.push({
      ref: `e${index}`,
      ...item,
      name: item.name.replace(/\s+/g, " ").trim().slice(0, 120),
    });
  };
  for (const link of page.links) {
    push({
      role: "link",
      name: link.text || link.href,
      tag: "a",
      href: link.href.slice(0, 500),
    });
  }
  for (const button of page.buttons) {
    push({ role: "button", name: button, tag: "button" });
  }
  for (const input of page.inputs) {
    const role =
      input.type === "checkbox"
        ? "checkbox"
        : input.type === "radio"
          ? "radio"
          : input.type === "search"
            ? "searchbox"
            : input.type === "textarea"
              ? "textbox"
              : input.type === "select"
                ? "combobox"
                : "textbox";
    push({
      role,
      name: input.label || input.name || input.placeholder || input.type,
      tag: input.type === "select" ? "select" : input.type === "textarea" ? "textarea" : "input",
      type: input.type,
      required: input.required,
    });
  }
  return elements.slice(0, 80);
}

export async function upsertKnowledge(
  ctx: MutationCtx,
  input: KnowledgeInput,
): Promise<{
  pages: number;
  edges: number;
  journeys: number;
  stalePages: number;
}> {
  const ts = Date.now();
  const accessible = new Map<string, ObservedPage>();
  for (const page of input.pages) {
    if (!page.accessible) continue;
    const path = normalizePath(page.url);
    if (!accessible.has(path)) accessible.set(path, page);
  }
  const knownUrls = new Set(accessible.keys());

  const existing = await ctx.db
    .query("graphPages")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  const byPath = new Map(existing.map((row) => [row.path, row]));

  for (const [path, page] of accessible) {
    const elements = elementsForPage(page);
    const payload = {
      testId: input.testId,
      projectId: input.projectId,
      path,
      url: page.url,
      title: page.title.slice(0, 200),
      pageType: classifyPage(page),
      authRequired: page.inputs.some((field) => field.type === "password"),
      summary: pageSummary(page),
      headings: page.headings.slice(0, 12).map((heading) => heading.slice(0, 160)),
      elements,
      forms: page.forms.slice(0, 12).map((form) => ({
        action: form.action.slice(0, 500),
        method: form.method.slice(0, 12),
        fields: form.fields,
        submitLabel: form.submitLabel?.slice(0, 120),
      })),
      screenshot: page.screenshot,
      lastExplorationId: input.explorationId,
      lastSeenAt: ts,
      contentHash: hash(
        `${page.title}|${elements.map((item) => `${item.role}:${item.name}`).join("|")}`,
      ),
      stale: false,
    };
    const current = byPath.get(path);
    if (current) {
      await ctx.db.patch(current._id, payload);
    } else {
      await ctx.db.insert("graphPages", { ...payload, firstSeenAt: ts });
    }
  }

  let stalePages = 0;
  for (const row of existing) {
    if (knownUrls.has(row.path)) continue;
    if (!row.stale) {
      await ctx.db.patch(row._id, { stale: true });
      stalePages += 1;
    }
  }

  const existingEdges = await ctx.db
    .query("graphEdges")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  const edgeKey = (from: string, to: string, label: string) =>
    `${from}|${to}|${label.toLowerCase()}`;
  const edgeMap = new Map(
    existingEdges.map((row) => [edgeKey(row.fromPath, row.toPath, row.label), row]),
  );
  const observedEdges = new Set<string>();

  for (const [path, page] of accessible) {
    for (const link of page.links) {
      if (link.external) continue;
      let target: string;
      try {
        target = normalizePath(new URL(link.href, input.baseUrl).toString());
      } catch {
        continue;
      }
      if (!knownUrls.has(target) || target === path) continue;
      const key = edgeKey(path, target, link.text || target);
      observedEdges.add(key);
      const current = edgeMap.get(key);
      if (current) {
        await ctx.db.patch(current._id, { lastSeenAt: ts, stale: false });
      } else {
        await ctx.db.insert("graphEdges", {
          testId: input.testId,
          projectId: input.projectId,
          fromPath: path,
          toPath: target,
          kind: "navigation",
          label: (link.text || target).slice(0, 160),
          lastSeenAt: ts,
          stale: false,
        });
      }
    }
  }

  for (const [key, row] of edgeMap) {
    if (observedEdges.has(key)) continue;
    if (!row.stale) await ctx.db.patch(row._id, { stale: true });
  }

  const journeys = deriveJourneys(accessible);
  const existingJourneys = await ctx.db
    .query("graphJourneys")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  const journeyMap = new Map(existingJourneys.map((row) => [row.key, row]));
  const keptKeys = new Set<string>();
  for (const journey of journeys) {
    keptKeys.add(journey.key);
    const payload = {
      testId: input.testId,
      projectId: input.projectId,
      ...journey,
      stale: false,
      updatedAt: ts,
    };
    const current = journeyMap.get(journey.key);
    if (current) await ctx.db.patch(current._id, payload);
    else
      await ctx.db.insert("graphJourneys", {
        ...payload,
        createdAt: ts,
      });
  }
  for (const row of existingJourneys) {
    if (keptKeys.has(row.key)) continue;
    if (!row.stale) await ctx.db.patch(row._id, { stale: true });
  }

  return {
    pages: accessible.size,
    edges: observedEdges.size,
    journeys: journeys.length,
    stalePages,
  };
}

interface JourneyRow {
  key: string;
  name: string;
  description: string;
  steps: Array<{ path: string; action: string; expected: string }>;
  preconditions: string;
  expectedOutcome: string;
  confidence: number;
  source: "discovered";
}

function deriveJourneys(pages: Map<string, ObservedPage>): JourneyRow[] {
  const journeys: JourneyRow[] = [];
  const firstOf = (type: QaPageType): [string, ObservedPage] | undefined =>
    [...pages.entries()].find(([, page]) => classifyPage(page) === type);
  const home = firstOf("home");
  const auth = firstOf("auth");
  const dashboard = firstOf("dashboard");
  const listing = firstOf("listing");
  const detail = firstOf("detail");
  const cart = firstOf("cart");
  const checkout = firstOf("checkout");

  const add = (journey: JourneyRow) => {
    if (journeys.some((item) => item.key === journey.key)) return;
    journeys.push(journey);
  };

  if (auth) {
    const destination = dashboard ?? home ?? detail ?? listing;
    add({
      key: "authentication",
      name: "Sign in and reach authenticated area",
      description:
        "Use the discovered credential form and verify that an authenticated destination is reachable.",
      steps: [
        {
          path: auth[0],
          action: "Fill the discovered username and password fields with configured test credentials",
          expected: "Credential fields accept input",
        },
        ...(destination
          ? [
              {
                path: destination[0],
                action: "Submit the sign-in form",
                expected: `The application leaves the login screen and shows ${destination[1].title || destination[0]}`,
              },
            ]
          : []),
      ],
      preconditions:
        "A test account is configured and the runner is authorized to use it. MFA and CAPTCHA are never bypassed.",
      expectedOutcome:
        "The login form is accepted and an authenticated page is displayed with a visible signed-in state.",
      confidence: destination ? 0.9 : 0.55,
      source: "discovered",
    });
  }

  if (home && listing && detail) {
    add({
      key: "browse-catalog",
      name: "Browse catalog to a product detail",
      description:
        "Start at the home page, open the discovered listing, then reach a detail page.",
      steps: [
        { path: home[0], action: "Open the home page", expected: "Home page renders" },
        {
          path: listing[0],
          action: "Follow a navigation link to the listing",
          expected: "Listing page renders its items",
        },
        {
          path: detail[0],
          action: "Open an item from the listing",
          expected: "A detail page with the item's information renders",
        },
      ],
      preconditions: "The public catalog is reachable.",
      expectedOutcome: "A visitor can move from the home page to a product detail page.",
      confidence: 0.85,
      source: "discovered",
    });
  } else if (home && detail) {
    add({
      key: "open-detail",
      name: "Open a detail page from home",
      description: "Use the discovered navigation to open an item detail page.",
      steps: [
        { path: home[0], action: "Open the home page", expected: "Home renders" },
        {
          path: detail[0],
          action: "Open an item detail link",
          expected: "Item detail renders",
        },
      ],
      preconditions: "The public site is reachable.",
      expectedOutcome: "An item detail page is displayed with its content.",
      confidence: 0.6,
      source: "discovered",
    });
  }

  if (detail && cart) {
    add({
      key: "add-to-cart",
      name: "Add a catalog item to the cart",
      description: "Open a detail page and add the item to the cart.",
      steps: [
        {
          path: detail[0],
          action: "Open the detail page and activate its add-to-cart control",
          expected: "The item is added and the cart reflects it",
        },
        {
          path: cart[0],
          action: "Open the cart",
          expected: "The cart page lists the added item",
        },
      ],
      preconditions: "A non-destructive test item is available.",
      expectedOutcome: "The cart contains the item selected on the detail page.",
      confidence: 0.8,
      source: "discovered",
    });
  }

  if (cart && checkout) {
    add({
      key: "checkout-entry",
      name: "Reach checkout from the cart",
      description:
        "Open the cart and proceed to the checkout entry screen without submitting payment or placing an order.",
      steps: [
        {
          path: cart[0],
          action: "Open the cart with an item present",
          expected: "Cart contents render",
        },
        {
          path: checkout[0],
          action: "Activate the checkout control",
          expected: "Checkout information is displayed",
        },
      ],
      preconditions:
        "An item is in the cart. Placing an order or paying is a consequential action and requires explicit approval.",
      expectedOutcome: "The checkout screen becomes reachable from the cart.",
      confidence: 0.75,
      source: "discovered",
    });
  }

  const searchPage = [...pages.entries()].find(([, page]) =>
    page.inputs.some(
      (input) =>
        input.type === "search" || /search/i.test(`${input.label} ${input.name}`),
    ),
  );
  if (searchPage) {
    const resultPage = listing ?? detail ?? searchPage;
    add({
      key: "search",
      name: "Search the catalog",
      description: "Use the discovered search field and inspect the result state.",
      steps: [
        {
          path: searchPage[0],
          action: "Enter a query in the search field and submit",
          expected: "A result list or a clear no-results state is shown",
        },
        {
          path: resultPage[0],
          action: "Inspect the search results",
          expected: "Results relate to the submitted query",
        },
      ],
      preconditions: "The site is reachable.",
      expectedOutcome: "Search returns a visible, relevant result state.",
      confidence: 0.65,
      source: "discovered",
    });
  }

  for (const [path, page] of pages) {
    const type = classifyPage(page);
    if (type !== "form" && type !== "settings") continue;
    add({
      key: `form-${slug(path) || "page"}`,
      name: `Submit the form on ${page.title || path}`,
      description: `The page exposes ${page.inputs.length} input(s) and ${page.forms.length} form(s).`,
      steps: [
        {
          path,
          action: "Open the form page and fill its visible fields with valid data",
          expected: "Fields accept the values",
        },
        {
          path,
          action: "Submit the form",
          expected: "A success confirmation or the next workflow step is displayed",
        },
      ],
      preconditions:
        "Use non-destructive test data. Do not submit payment, deletion, or publishing actions.",
      expectedOutcome: "The form accepts valid input and reports a visible success state.",
      confidence: 0.5,
      source: "discovered",
    });
    if (journeys.length >= 8) break;
  }

  return journeys.slice(0, 10);
}
