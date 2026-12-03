import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import {
  action,
  internalQuery,
} from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { chatJson, chatText, type ChatConfig } from "./lib/llmClient";
import {
  qaGoalCategory,
  type QaAssertionType,
  type QaGoalCategory,
} from "./lib/qaValidators";
import { computeCoverage, computeMetrics } from "./qa";
import { resolveWebAuth } from "./lib/webAuth";

type Priority = "low" | "medium" | "high" | "critical";
const PRIORITIES = new Set(["low", "medium", "high", "critical"]);
const CATEGORIES = new Set<QaGoalCategory>([
  "functional",
  "positive",
  "negative",
  "boundary",
  "ui",
  "navigation",
  "authentication",
  "form_validation",
  "regression",
]);

function asText(value: unknown, max = 600): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asPriority(value: unknown): Priority {
  const text = asText(value, 20).toLowerCase();
  return PRIORITIES.has(text) ? (text as Priority) : "medium";
}

function asCategory(value: unknown): QaGoalCategory {
  const text = asText(value, 40).toLowerCase();
  return CATEGORIES.has(text as QaGoalCategory)
    ? (text as QaGoalCategory)
    : "functional";
}

function uniqueStrings(value: unknown, max = 10, limit = 400): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    const text = asText(entry, limit);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    result.push(text);
    if (result.length >= max) break;
  }
  return result;
}

interface AppContext {
  test: {
    id: string;
    projectId: Id<"projects">;
    name: string;
    url: string;
    environment: string;
    description: string | null;
    authType: string;
    credentialsConfigured: boolean;
    testingTypes: string[];
    allowedDomain: string;
  };
  pages: Array<{
    path: string;
    url: string;
    title: string;
    pageType: string;
    authRequired: boolean;
    summary: string;
    headings: string[];
    elements: Array<{
      ref: string;
      role: string;
      name: string;
      href?: string;
      required?: boolean;
    }>;
    forms: Array<{ fields: number; submitLabel?: string }>;
  }>;
  journeys: Array<{
    key: string;
    name: string;
    description: string;
    steps: Array<{ path: string; action: string; expected: string }>;
    preconditions: string;
    expectedOutcome: string;
  }>;
  goals: Array<{
    title: string;
    status: string;
    category: string;
    relatedPages: string[];
    lastVerdict: string | null;
  }>;
  defects: Array<{
    code: string;
    title: string;
    severity: string;
    status: string;
  }>;
  stalePages: number;
  coverage: Awaited<ReturnType<typeof computeCoverage>>;
  metrics: Awaited<ReturnType<typeof computeMetrics>>;
}

async function loadContext(
  ctx: QueryCtx,
  testId: Id<"webTests">,
): Promise<AppContext> {
  const test = await ctx.db.get(testId);
  if (!test) throw new Error("Application not found");
  const auth = await resolveWebAuth(ctx, test);
  const pages = (
    await ctx.db
      .query("graphPages")
      .withIndex("by_test", (q) => q.eq("testId", testId))
      .collect()
  ).filter((page) => !page.stale);
  const journeys = (
    await ctx.db
      .query("graphJourneys")
      .withIndex("by_test", (q) => q.eq("testId", testId))
      .collect()
  ).filter((journey) => !journey.stale);
  const goals = await ctx.db
    .query("qaGoals")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .collect();
  const defects = await ctx.db
    .query("qaDefects")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .order("desc")
    .take(20);
  return {
    test: {
      id: test._id,
      projectId: test.projectId,
      name: test.name,
      url: test.url,
      environment: test.environment,
      description: test.description ?? null,
      authType: auth.authType,
      credentialsConfigured: Boolean(auth.credentials),
      testingTypes: test.testingTypes,
      allowedDomain: test.scope.allowedDomain,
    },
    pages: pages
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((page) => ({
        path: page.path,
        url: page.url,
        title: page.title,
        pageType: page.pageType,
        authRequired: page.authRequired,
        summary: page.summary,
        headings: page.headings.slice(0, 5),
        elements: page.elements.slice(0, 24).map((element) => ({
          ref: element.ref,
          role: element.role,
          name: element.name,
          href: element.href,
          required: element.required,
        })),
        forms: page.forms.map((form) => ({
          fields: form.fields,
          submitLabel: form.submitLabel,
        })),
      })),
    journeys: journeys.map((journey) => ({
      key: journey.key,
      name: journey.name,
      description: journey.description,
      steps: journey.steps,
      preconditions: journey.preconditions,
      expectedOutcome: journey.expectedOutcome,
    })),
    goals: goals.map((goal) => ({
      title: goal.title,
      status: goal.status,
      category: goal.category,
      relatedPages: goal.relatedPages,
      lastVerdict: goal.lastVerdict ?? null,
    })),
    defects: defects.map((defect) => ({
      code: defect.code,
      title: defect.title,
      severity: defect.severity,
      status: defect.status,
    })),
    stalePages: (
      await ctx.db
        .query("graphPages")
        .withIndex("by_test", (q) => q.eq("testId", testId))
        .collect()
    ).filter((page) => page.stale).length,
    coverage: await computeCoverage(ctx, testId),
    metrics: await computeMetrics(ctx, testId),
  };
}

export const context = internalQuery({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => await loadContext(ctx, args.testId),
});

interface GeneratedGoal {
  title: string;
  description: string;
  preconditions: string;
  expectedOutcome: string;
  verification: string[];
  relatedPages: string[];
  priority: Priority;
  category: QaGoalCategory;
}

function parseGoalList(raw: unknown, context: AppContext): GeneratedGoal[] {
  const source = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { goals?: unknown }).goals)
      ? ((raw as { goals: unknown[] }).goals)
      : [];
  const knownPaths = new Set(context.pages.map((page) => page.path));
  const goals: GeneratedGoal[] = [];
  const seen = new Set<string>();
  for (const item of source.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = asText(record.title, 160);
    const description = asText(record.description, 800) || title;
    const expectedOutcome = asText(record.expectedOutcome, 800);
    const verification = uniqueStrings(record.verification, 6, 300);
    if (title.length < 8 || expectedOutcome.length < 8 || verification.length === 0) {
      continue;
    }
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const relatedPages = uniqueStrings(record.relatedPages, 6, 120).filter((path) =>
      knownPaths.has(path.startsWith("/") ? path : `/${path}`),
    );
    goals.push({
      title,
      description,
      preconditions: asText(record.preconditions, 600),
      expectedOutcome,
      verification,
      relatedPages: relatedPages.map((path) => (path.startsWith("/") ? path : `/${path}`)),
      priority: asPriority(record.priority),
      category: asCategory(record.category),
    });
  }
  return goals;
}

export const generateGoals = action({
  args: {
    testId: v.id("webTests"),
    focus: v.optional(v.string()),
    count: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    created: number;
    skipped: string[];
    model: string;
    reviewed: boolean;
    note: string;
  }> => {
    const context = await ctx.runQuery(internal.qaPlanning.context, {
      testId: args.testId,
    });
    if (context.pages.length === 0) {
      throw new Error(
        "Explore the application first. Goals must be grounded in observed pages.",
      );
    }
    const config = await ctx.runQuery(internal.settings.agentConfig, {});
    if (!config.apiKey) {
      throw new Error(
        "No AI provider key is configured. Add one in Settings or set AI_API_KEY.",
      );
    }
    const wanted = Math.max(1, Math.min(args.count ?? 6, 10));
    const digest = {
      application: {
        name: context.test.name,
        url: context.test.url,
        environment: context.test.environment,
        description: context.test.description,
        authentication: context.test.authType,
        credentialsConfigured: context.test.credentialsConfigured,
        allowedDomain: context.test.allowedDomain,
      },
      pages: context.pages.map((page) => ({
        path: page.path,
        title: page.title,
        pageType: page.pageType,
        authRequired: page.authRequired,
        summary: page.summary,
        headings: page.headings,
        controls: page.elements
          .filter((element) => ["button", "link", "tab", "menuitem"].includes(element.role))
          .slice(0, 10)
          .map((element) => element.name),
        fields: page.elements
          .filter((element) =>
            ["textbox", "searchbox", "checkbox", "radio", "combobox"].includes(element.role),
          )
          .slice(0, 10)
          .map((element) => `${element.name}${element.required ? " (required)" : ""}`),
        forms: page.forms,
      })),
      discoveredJourneys: context.journeys,
      existingGoals: context.goals.map((goal) => ({
        title: goal.title,
        status: goal.status,
        lastVerdict: goal.lastVerdict,
      })),
      openDefects: context.defects,
    };

    const raw = await chatJson({
      config: {
        apiKey: config.apiKey,
        baseUrl: config.baseUrl,
        model: config.model,
      },
      messages: [
        {
          role: "system",
          content: `You write test goals for a goal-based UI testing agent.
A goal describes WHAT should be true, never HOW to click. The agent decides the steps at runtime.
Ground every goal in the supplied pages, controls, and journeys. Do not invent pages or controls.
Each verification entry must be an observable, mechanically checkable statement (visible text, URL, element, or dialog).
Quote the literal text, URL, or element label the agent should check. Never write vague checks such as "an error message is visible", "the user cannot submit", or a DOM/CSS attribute check.
Skip consequential actions (payment, deletion, publishing) unless the goal explicitly stops before the irreversible step.
${context.test.authType !== "none" ? "Authentication is handled by the harness before goals run. Do not generate sign-in, password entry, or masked-password goals." : "No credentials are configured; login goals may be generated and the agent will type values it finds on the page."}
Return JSON only: {"goals":[{"title","description","preconditions","expectedOutcome","verification":["..."],"relatedPages":["/path"],"priority":"low|medium|high|critical","category":"functional|positive|negative|boundary|ui|navigation|authentication|form_validation|regression"}]}`,
        },
        {
          role: "user",
          content: [
            `Generate ${wanted} distinct goals.`,
            args.focus ? `Focus: ${args.focus}` : "",
            args.focus
              ? "Only use paths that appear in the supplied pages."
              : "Cover the most valuable journeys first.",
            JSON.stringify(digest),
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
      maxTokens: 4000,
      temperature: 0.2,
      timeoutMs: 120_000,
    });

    const proposed = parseGoalList(raw, context);
    if (proposed.length === 0) {
      throw new Error("The model did not return any valid, grounded goal.");
    }
    const knownPaths = new Set(context.pages.map((page) => page.path));
    const fallbackPath =
      context.pages.find((page) => page.pageType === "home")?.path ??
      context.pages[0].path;
    let created = 0;
    const skipped: string[] = [];
    for (const goal of proposed) {
      if (
        context.test.authType !== "none" &&
        goal.category === "authentication"
      ) {
        skipped.push(`${goal.title}: authentication is handled by the harness`);
        continue;
      }
      const relatedPages =
        goal.relatedPages.length > 0
          ? goal.relatedPages.filter((path) => knownPaths.has(path))
          : [fallbackPath];
      if (relatedPages.length === 0) {
        skipped.push(`${goal.title}: no known page`);
        continue;
      }
      try {
        await ctx.runMutation(api.qa.createGoal, {
          testId: args.testId,
          title: goal.title,
          description: goal.description,
          preconditions: goal.preconditions || undefined,
          expectedOutcome: goal.expectedOutcome,
          verification: goal.verification,
          relatedPages,
          priority: goal.priority,
          category: goal.category,
          status: "draft",
          source: "ai",
          createdBy: `ai:${config.model}`,
        });
        created += 1;
      } catch (error) {
        skipped.push(
          `${goal.title}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return {
      created,
      skipped,
      model: config.model,
      reviewed: false,
      note: "Generated goals are drafts. A human must review and approve them before execution.",
    };
  },
});

export const projectDigest = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) return null;
    const tests = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(200)
      .then((rows) => rows.filter((test) => !test.archived));
    return {
      project: {
        name: project.name,
        description: project.description ?? null,
        rootPath: project.rootPath ?? null,
      },
      sessions: tests.slice(0, 10).map((test) => ({
        name: test.name,
        url: test.url,
        environment: test.environment,
        lastRunAt: test.lastRunAt ?? null,
        lastRunStatus: test.lastRunStatus ?? null,
        lastPassRate: test.lastPassRate ?? null,
      })),
      sessionCount: tests.length,
    };
  },
});

export const askAssistant = action({
  args: { testId: v.id("webTests"), question: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{
    answer: string;
    proposedAction: { kind: string; reason: string } | null;
    model: string | null;
  }> => {
    const question = args.question.trim();
    if (question.length < 2) throw new Error("Ask a question first.");
    const context = await ctx.runQuery(internal.qaPlanning.context, {
      testId: args.testId,
    });
    const history = await ctx.runQuery(api.qa.assistantHistory, {
      projectId: context.test.projectId,
      testId: args.testId,
    });
    const config = await ctx.runQuery(internal.settings.agentConfig, {});
    const project = await ctx.runQuery(internal.qaPlanning.projectDigest, {
      projectId: context.test.projectId,
    });
    await ctx.runMutation(api.qa.appendAssistantMessage, {
      testId: args.testId,
      role: "user",
      content: question,
    });
    if (!config.apiKey) {
      const content =
        "No AI provider key is configured, so I cannot answer with a model. The dashboard and goal data are still available on this page.";
      await ctx.runMutation(api.qa.appendAssistantMessage, {
        testId: args.testId,
        role: "assistant",
        content,
        error: true,
      });
      return { answer: content, proposedAction: null, model: null };
    }
    const digest = {
      application: {
        name: context.test.name,
        url: context.test.url,
        environment: context.test.environment,
        authentication: context.test.authType,
        credentialsConfigured: context.test.credentialsConfigured,
        allowedDomain: context.test.allowedDomain,
      },
      project: project
        ? {
            name: project.project.name,
            description: project.project.description,
            rootPath: project.project.rootPath,
          }
        : null,
      knowledgeGraph: {
        pages: context.pages.map((page) => ({
          path: page.path,
          title: page.title,
          pageType: page.pageType,
          authRequired: page.authRequired,
          summary: page.summary,
        })),
        stalePages: context.stalePages,
        journeys: context.journeys.map((journey) => ({
          name: journey.name,
          steps: journey.steps.map((step) => step.path),
          expectedOutcome: journey.expectedOutcome,
        })),
      },
      goals: context.goals,
      defects: context.defects,
      coverage: context.coverage,
      metrics: context.metrics,
    };
    const chatConfig = {
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
    };
    const dataMessage = {
      role: "user" as const,
      content: `QUESTION: ${question}\n\nAPPLICATION DATA:\n${JSON.stringify(digest)}`,
    };
    const historyMessages = history.slice(-12).map((message) => ({
      role: message.role as "user" | "assistant",
      content: message.content,
    }));
    let answer = "";
    let proposedAction: { kind: string; reason: string } | null = null;
    try {
      const raw = await chatJson({
        config: chatConfig,
        messages: [
          {
            role: "system",
            content: `You are the QA assistant for one application. Answer only from the supplied data.
Rules:
- The data includes project metadata (name, description, root path, base URL) but not the project's source files. Never claim to know the codebase, stack, or features that are not in the data.
- Never invent pages, goals, verdicts, defects, percentages, or executions. If data is missing, say so.
- Distinguish discussion from execution. You cannot execute tests, approve goals, or change data; the human must confirm those actions in the interface.
- When the human asks for an execution or new goals, describe what would happen and set proposedAction. Do not claim it already happened.
- Coverage values are structural counts from the knowledge graph; explain the denominator when you cite them.
- Reply in the same language as the human's latest message; an Indonesian message gets an Indonesian answer, never Vietnamese.
- If the human asks to test but gave no URL, ask for the URL. Never claim you lack browser access.
Return JSON only: {"answer":"...","proposedAction":{"kind":"start_execution"|"generate_goals"|"explore","reason":"..."}|null}`,
          },
          ...historyMessages,
          dataMessage,
        ],
        maxTokens: 900,
        temperature: 0.2,
        timeoutMs: 60_000,
      });
      const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      answer = asText(record.answer, 4000);
      const proposed =
        record.proposedAction && typeof record.proposedAction === "object"
          ? (record.proposedAction as Record<string, unknown>)
          : null;
      const kind = proposed ? asText(proposed.kind, 40) : "";
      proposedAction =
        proposed && ["start_execution", "generate_goals", "explore"].includes(kind)
          ? { kind, reason: asText(proposed.reason, 400) }
          : null;
    } catch {
      answer = (
        await chatText({
          config: chatConfig,
          messages: [
            {
              role: "system",
              content: `You are the QA assistant for one application. Answer only from the supplied data, in plain text.
- Never invent pages, goals, verdicts, defects, percentages, or executions. If data is missing, say so.
- You cannot execute tests, approve goals, or change data; the human must confirm those actions in the interface.
- Reply in the same language as the human's latest message; an Indonesian message gets an Indonesian answer.
- Keep the reply short and factual.`,
            },
            ...historyMessages,
            dataMessage,
          ],
          maxTokens: 700,
          temperature: 0.2,
          timeoutMs: 60_000,
        })
      ).trim();
    }
    if (!answer) throw new Error("The assistant returned an empty answer.");
    await ctx.runMutation(api.qa.appendAssistantMessage, {
      testId: args.testId,
      role: "assistant",
      content: answer,
      model: config.model,
    });
    return { answer, proposedAction, model: config.model };
  },
});

export const chat = action({
  args: {
    message: v.string(),
    projectId: v.optional(v.id("projects")),
    history: v.optional(
      v.array(
        v.object({
          role: v.union(v.literal("user"), v.literal("assistant")),
          content: v.string(),
        }),
      ),
    ),
  },
  handler: async (ctx, args): Promise<{ answer: string; model: string | null }> => {
    const message = args.message.trim().slice(0, 2000);
    if (!message) throw new Error("Type a message first.");
    const config = await ctx.runQuery(internal.settings.agentConfig, {});
    if (!config.apiKey) {
      return {
        answer:
          "No AI provider key is configured yet. Open Settings to add one, then send an app URL and what to check to start a QA session.",
        model: null,
      };
    }
    const history = (args.history ?? [])
      .slice(-10)
      .map((entry) => ({
        role: entry.role,
        content: entry.content.trim().slice(0, 2000),
      }))
      .filter((entry) => entry.content.length > 0);
    const project = args.projectId
      ? await ctx.runQuery(internal.qaPlanning.projectDigest, {
          projectId: args.projectId,
        })
      : null;
    const projectLine = project
      ? `Project "${project.project.name}".`
      : "No project is selected.";
    const answer = await chatText({
      config: {
        apiKey: config.apiKey,
        baseUrl: config.baseUrl,
        model: config.model,
      },
      messages: [
        {
          role: "system",
          content: `You are FharQA, the QA assistant inside a QA dashboard.
- Reply to the human's latest message directly and briefly. Never open with, or volunteer, a project summary, description, file path, or session list; mention a project detail only when the human asks for that detail.
- ${projectLine} If the human wants to test something but gives no URL, ask for the app URL and what to check; otherwise just answer the message.
- You have no access to source files. Never claim to know the codebase, stack, or features beyond this chat.
- You cannot browse from this chat. A session starts when the human provides an app URL; describe that step instead of claiming it already happened, and never say you lack browser access.
- Do not invent pages, goals, verdicts, defects, percentages, or executions.
- Default to Indonesian. Only answer in another language when the human's latest message is clearly and entirely written in that language.`,
        },
        ...history,
        { role: "user", content: message },
      ],
      maxTokens: 700,
      temperature: 0.2,
      timeoutMs: 45_000,
    });
    const text = answer.trim();
    if (!text) throw new Error("The assistant returned an empty answer.");
    return { answer: text.slice(0, 4000), model: config.model };
  },
});
