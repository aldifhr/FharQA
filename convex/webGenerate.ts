import { v } from "convex/values";
import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  generateCasesFromObservations,
  type GeneratedCase,
  type GeneratedStep,
  type ObservedPage,
} from "./lib/webCaseGenerator";
import { WEB_TEST_TYPES, type WebTestType } from "./lib/webValidators";

const ACTION_SET = new Set<GeneratedStep["action"]>([
  "goto",
  "fill",
  "click",
  "press",
  "select",
  "wait",
  "expect_visible",
  "expect_not_visible",
  "expect_text",
  "expect_url",
  "expect_title",
  "expect_attribute",
  "expect_status",
]);

const PRIORITIES = new Set(["low", "medium", "high", "critical"]);
const TYPES = new Set<string>(WEB_TEST_TYPES);

interface AgentConfig {
  apiKey: string | null;
  baseUrl: string;
  model: string;
}

interface GenerationContext {
  test: {
    name: string;
    url: string;
    environment: string;
    testingTypes: WebTestType[];
    authType: string;
    scope: { allowedDomain: string; maxPages: number; maxDepth: number };
  };
  exploration: {
    _id: Id<"webExplorations">;
    pages: ObservedPage[];
    limitations: string[];
    authRequired: boolean;
    loginSucceeded: boolean | null;
  };
  existingCodes: string[];
}

function extractJson(raw: string): unknown {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

function asText(value: unknown, max = 600): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function observedPath(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return "/";
  }
}

function normalizeGoto(
  value: string,
  testUrl: string,
  allowedDomain: string,
  observedUrls: Set<string>,
): string | null {
  let candidate: URL;
  try {
    candidate = new URL(value, testUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(candidate.protocol)) return null;
  const host = candidate.hostname.toLowerCase();
  if (host !== allowedDomain && !host.endsWith(`.${allowedDomain}`)) return null;
  const path = observedPath(candidate.toString());
  const observed = [...observedUrls].some(
    (url) => observedPath(url) === path || path === "/",
  );
  return observed ? candidate.toString() : null;
}

function normalizeSteps(
  raw: unknown,
  pageByPath: Map<string, ObservedPage>,
  testUrl: string,
  allowedDomain: string,
  observedUrls: Set<string>,
): GeneratedStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: GeneratedStep[] = [];
  for (const item of raw.slice(0, 24)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const action = asText(record.action, 40) as GeneratedStep["action"];
    if (!ACTION_SET.has(action)) continue;
    const target = asText(record.target, 400) || undefined;
    const value = asText(record.value, 600) || undefined;
    const expected = asText(record.expected, 400) || undefined;
    const description = asText(record.description, 400) || undefined;
    if (action === "goto") {
      const normalized = normalizeGoto(
        target ?? value ?? "",
        testUrl,
        allowedDomain,
        observedUrls,
      );
      if (!normalized) continue;
      steps.push({
        action,
        target: normalized,
        expected,
        description,
      });
      continue;
    }
    if (
      ["fill", "click", "press", "select", "expect_visible", "expect_not_visible", "expect_text", "expect_attribute"].includes(
        action,
      ) &&
      !target
    ) {
      continue;
    }
    steps.push({ action, target, value, expected, description });
  }

  const hasVerification = steps.some((step) => step.action.startsWith("expect_"));
  if (!hasVerification) {
    const page = [...pageByPath.values()][0];
    if (page) {
      steps.push({
        action: "expect_title",
        value: page.title,
        expected: `The page title contains "${page.title}"`,
        description: "Injected explicit verification from the observed page title.",
      });
    }
  }
  return steps;
}

function normalizeAiCases(
  raw: unknown,
  context: GenerationContext,
): GeneratedCase[] {
  const pages = context.exploration.pages.filter((page) => page.accessible);
  const observedUrls = new Set(pages.map((page) => page.url));
  const pageByPath = new Map(pages.map((page) => [observedPath(page.url), page]));
  const selected = new Set(context.test.testingTypes);
  const payload = raw as { cases?: unknown[] } | null;
  if (!payload || !Array.isArray(payload.cases)) return [];

  const cases: GeneratedCase[] = [];
  const seen = new Set<string>();
  for (const item of payload.cases.slice(0, 40)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const scenario = asText(record.scenario, 200);
    const expectedResult = asText(record.expectedResult, 600);
    if (scenario.length < 5 || expectedResult.length < 5) continue;
    if (seen.has(scenario.toLowerCase())) continue;
    const type = TYPES.has(asText(record.testType))
      ? (asText(record.testType) as WebTestType)
      : "functional";
    if (!selected.has(type)) continue;
    const steps = normalizeSteps(
      record.steps,
      pageByPath,
      context.test.url,
      context.test.scope.allowedDomain,
      observedUrls,
    );
    if (steps.length === 0) continue;
    const priority = PRIORITIES.has(asText(record.priority))
      ? (asText(record.priority) as GeneratedCase["priority"])
      : "medium";
    const observations = Array.isArray(record.observations)
      ? record.observations
          .map((entry) => asText(entry, 400))
          .filter((entry) => observedUrls.has(entry))
          .slice(0, 10)
      : [];
    seen.add(scenario.toLowerCase());
    cases.push({
      scenario,
      description: asText(record.description, 1200) || scenario,
      preconditions: asText(record.preconditions, 600) || undefined,
      steps,
      testData: asText(record.testData, 600) || undefined,
      expectedResult,
      priority,
      testType: type,
      observations,
    });
    if (cases.length >= 24) break;
  }
  return cases;
}

function promptFor(context: GenerationContext): string {
  const pages = context.exploration.pages
    .filter((page) => page.accessible)
    .map((page) => ({
      url: page.url,
      title: page.title,
      headings: page.headings.slice(0, 6),
      buttons: page.buttons.slice(0, 8),
      links: page.links
        .filter((link) => !link.external)
        .slice(0, 10)
        .map((link) => ({ text: link.text, href: link.href })),
      inputs: page.inputs.slice(0, 12),
      forms: page.forms.slice(0, 5),
    }));

  return `You are a senior QA engineer. Generate manual browser test cases from ACTUAL website observations only.

Rules:
- Never invent pages, fields, links, or functionality that are not in the observation map.
- Every case must include at least one explicit verification step: expect_visible, expect_not_visible, expect_text, expect_url, expect_title, expect_attribute, or expect_status.
- Use only these step actions: goto, fill, click, press, select, wait, expect_visible, expect_not_visible, expect_text, expect_url, expect_title, expect_attribute, expect_status.
- goto targets must be one of the observed URLs.
- Do not create steps that submit destructive actions (delete, purchase, send, publish, pay) unless the case only verifies that the control exists without clicking it.
- Do not put credentials in test data. Use {{credentials.username}} and {{credentials.password}} placeholders.
- Only generate these selected test types: ${context.test.testingTypes.join(", ")}.
- Return JSON only in this shape:
{"cases":[{"scenario":"","description":"","preconditions":"","steps":[{"action":"goto","target":"https://...","value":"","expected":"","description":""}],"testData":"","expectedResult":"","priority":"low|medium|high|critical","testType":"one selected type","observations":["observed url"]}]}

Website: ${context.test.url}
Environment: ${context.test.environment}
Allowed domain: ${context.test.scope.allowedDomain}
Authentication configured: ${context.test.authType}
Exploration limitations: ${context.exploration.limitations.join(" | ") || "none"}

Observed pages:
${JSON.stringify(pages, null, 2)}`;
}

async function callModel(
  config: AgentConfig,
  prompt: string,
): Promise<unknown> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You generate schema-valid QA test cases grounded in browser observations. Output JSON only.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `AI provider returned ${response.status}${body ? `: ${body.slice(0, 240)}` : ""}`,
    );
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI provider returned an empty response.");
  return extractJson(content);
}

export const generateCases = action({
  args: { testId: v.id("webTests"), replaceDrafts: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{
    count: number;
    source: "ai" | "observations";
    notice: string;
  }> => {
    const context = (await ctx.runQuery(
      internal.webTests.generationContext,
      { testId: args.testId },
    )) as GenerationContext;

    const config = (await ctx.runQuery(
      internal.settings.agentConfig,
      {},
    )) as AgentConfig;

    let cases: GeneratedCase[] = [];
    let source: "ai" | "observations" = "observations";
    let notice = "";

    if (config.apiKey) {
      try {
        const raw = await callModel(config, promptFor(context));
        cases = normalizeAiCases(raw, context);
        if (cases.length > 0) {
          source = "ai";
          notice = `Generated ${cases.length} observation-grounded cases with ${config.model}.`;
        } else {
          notice =
            "The AI response did not contain valid cases grounded in the observed pages. Observation-based cases were generated instead.";
        }
      } catch (error) {
        notice = `AI generation failed: ${
          error instanceof Error ? error.message : String(error)
        }. Observation-based cases were generated instead.`;
      }
    } else {
      notice =
        "No AI provider key is configured. Cases were generated deterministically from the Playwright observation map. Add a key in Settings for AI-authored scenarios.";
    }

    if (cases.length === 0) {
      cases = generateCasesFromObservations(
        context.exploration.pages,
        context.test.testingTypes,
      );
    }
    if (cases.length === 0) {
      throw new Error(
        "No cases could be generated. Explore at least one accessible page first.",
      );
    }

    await ctx.runMutation(api.webTests.saveGeneratedCases, {
      testId: args.testId,
      source,
      cases,
      replaceDrafts: args.replaceDrafts ?? true,
    });

    return { count: cases.length, source, notice };
  },
});
