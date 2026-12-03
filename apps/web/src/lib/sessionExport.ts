import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { formatDate, formatDuration } from "./format";

export type SessionExport = NonNullable<
  FunctionReturnType<typeof api.qa.exportSession>
>;

function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return text.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
}

function table(headers: string[], rows: unknown[][]): string {
  if (rows.length === 0) return "_None recorded._";
  return [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}

export function sessionExportSlug(data: SessionExport): string {
  const name = data.test.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return `${name.replace(/^-+|-+$/g, "") || "session"}-${data.test._id}`;
}

export function sessionExportToJson(data: SessionExport): string {
  return JSON.stringify(data, null, 2);
}

export function sessionExportToMarkdown(data: SessionExport): string {
  const { test, project, exploration } = data;
  const lines: string[] = [];

  lines.push(`# ${test.name}`, "");

  lines.push(
    table(
      ["Field", "Value"],
      [
        ["Project", project ? `${project.name} (${project.slug})` : "—"],
        ["Session", test._id],
        ["URL", test.url],
        ["Environment", test.environment],
        ["Created", formatDate(test.createdAt)],
        ["Updated", formatDate(test.updatedAt)],
        ["Exported", formatDate(data.exportedAt)],
        ["Agent mode", test.testingTypes.join(", ") || "—"],
      ],
    ),
    "",
  );

  if (test.prompt || test.description) {
    lines.push("## Prompt", "");
    lines.push("```", test.prompt ?? test.description ?? "", "```", "");
  }

  lines.push("## Exploration", "");
  if (exploration) {
    lines.push(
      table(
        ["Field", "Value"],
        [
          ["Status", exploration.status],
          ["Pages", exploration.pages.length],
          ["Auth required", exploration.authRequired ? "yes" : "no"],
          ["Login succeeded", exploration.loginSucceeded ? "yes" : "no"],
          ["Started", formatDate(exploration.startedAt ?? null)],
          ["Finished", formatDate(exploration.finishedAt ?? null)],
          ["Duration", formatDuration(exploration.durationMs ?? null)],
          ["Error", exploration.error ?? ""],
        ],
      ),
      "",
    );
    if (exploration.limitations.length > 0) {
      lines.push("Limitations:", "");
      lines.push(...exploration.limitations.map((item) => `- ${item}`), "");
    }
  } else {
    lines.push("_No exploration recorded._", "");
  }

  lines.push("## Knowledge graph", "");
  lines.push("### Pages", "");
  lines.push(
    table(
      ["Path", "Title", "Type", "Auth", "Stale", "Summary"],
      data.pages.map((page) => [
        page.path,
        page.title,
        page.pageType,
        page.authRequired ? "yes" : "no",
        page.stale ? "yes" : "no",
        page.summary,
      ]),
    ),
    "",
  );
  lines.push("### Edges", "");
  lines.push(
    table(
      ["From", "To", "Kind", "Label"],
      data.edges.map((edge) => [
        edge.fromPath,
        edge.toPath,
        edge.kind,
        edge.label,
      ]),
    ),
    "",
  );
  lines.push("### Journeys", "");
  if (data.journeys.length === 0) {
    lines.push("_None recorded._", "");
  } else {
    for (const journey of data.journeys) {
      lines.push(
        `#### ${journey.name}`,
        "",
        `- Key: \`${journey.key}\``,
        `- Source: ${journey.source}${journey.stale ? " (stale)" : ""}`,
        `- Confidence: ${journey.confidence}`,
        `- Preconditions: ${journey.preconditions || "—"}`,
        `- Expected: ${journey.expectedOutcome || "—"}`,
        "",
      );
      if (journey.description) lines.push(journey.description, "");
      if (journey.steps.length > 0) {
        lines.push(
          table(
            ["Path", "Action", "Expected"],
            journey.steps.map((step) => [
              step.path,
              step.action,
              step.expected,
            ]),
          ),
          "",
        );
      }
    }
  }

  lines.push("## Goals", "");
  if (data.goals.length === 0) {
    lines.push("_None recorded._", "");
  } else {
    for (const goal of data.goals) {
      lines.push(
        `### ${goal.title}`,
        "",
        `- ID: \`${goal._id}\``,
        `- Status: ${goal.status}`,
        `- Priority: ${goal.priority}`,
        `- Category: ${goal.category}`,
        `- Source: ${goal.source} (by ${goal.createdBy})`,
        `- Last verdict: ${goal.lastVerdict ?? "not run"}`,
        `- Expected outcome: ${goal.expectedOutcome}`,
        `- Preconditions: ${goal.preconditions || "—"}`,
        `- Related pages: ${goal.relatedPages.join(", ") || "—"}`,
        "",
      );
      if (goal.description) lines.push(goal.description, "");
      if (goal.verification.length > 0) {
        lines.push("Verification:", "", ...goal.verification.map((v) => `- ${v}`), "");
      }
    }
  }

  lines.push("## Executions", "");
  if (data.executions.length === 0) {
    lines.push("_None recorded._", "");
  } else {
    for (const execution of data.executions) {
      lines.push(
        `### ${formatDate(execution.requestedAt)} — ${execution.status}`,
        "",
        `- ID: \`${execution._id}\``,
        `- Verdict: ${execution.verdict ?? "—"}`,
        `- Agent: ${execution.agentMode}${execution.model ? ` (${execution.model})` : ""}`,
        `- Duration: ${formatDuration(execution.durationMs ?? null)}`,
        `- Progress: ${execution.progress.completed}/${execution.progress.total}`,
        `- Goals: ${execution.goalIds.join(", ") || "—"}`,
        `- Error: ${execution.error ?? "—"}`,
        "",
      );
      if (execution.summary) lines.push(execution.summary, "");

      const executionResults = data.results.filter(
        (result) => result.executionId === execution._id,
      );
      if (executionResults.length > 0) {
        lines.push("#### Results", "");
        for (const result of executionResults) {
          lines.push(
            `##### ${result.verdict} — ${result.status}`,
            "",
            `- Goal: \`${result.goalId}\``,
            `- Confidence: ${result.confidence}`,
            `- Steps: ${result.steps}`,
            `- Duration: ${formatDuration(result.durationMs ?? null)}`,
            `- Expected: ${result.expectedOutcome}`,
            `- Actual: ${result.actualOutcome}`,
            "",
          );
          if (result.reasoning) lines.push(result.reasoning, "");
          if (result.assertions.length > 0) {
            lines.push("Assertions:", "");
            lines.push(
              table(
                ["Met", "Kind", "Expected", "Detail"],
                result.assertions.map((assertion) => [
                  assertion.met ? "yes" : "no",
                  assertion.kind,
                  assertion.expected,
                  assertion.detail,
                ]),
              ),
              "",
            );
          }
          if (result.consoleErrors.length > 0) {
            lines.push("Console errors:", "");
            lines.push(...result.consoleErrors.map((item) => `- ${item}`), "");
          }
          if (result.networkFailures.length > 0) {
            lines.push("Network failures:", "");
            lines.push(...result.networkFailures.map((item) => `- ${item}`), "");
          }
          if (result.evidence.length > 0) {
            lines.push("Evidence:", "");
            lines.push(
              ...result.evidence.map(
                (item) =>
                  `- ${item.kind}: ${item.path}${item.label ? ` — ${item.label}` : ""}`,
              ),
              "",
            );
          }
        }
      }

      const executionSteps = data.steps.filter(
        (step) => step.executionId === execution._id,
      );
      if (executionSteps.length > 0) {
        lines.push("#### Steps", "");
        lines.push(
          table(
            ["#", "Phase", "Action", "Target", "Result", "URL", "Observation"],
            executionSteps.map((step) => [
              step.index,
              step.phase,
              step.action ?? "",
              step.target ?? "",
              step.result ?? "",
              step.url ?? "",
              step.observation ?? "",
            ]),
          ),
          "",
        );
      }
    }
  }

  const executionIds = new Set(data.executions.map((item) => item._id));
  const defects = data.defects.filter((defect) =>
    executionIds.has(defect.executionId),
  );
  lines.push("## Defects", "");
  if (defects.length === 0) {
    lines.push("_None recorded._", "");
  } else {
    for (const defect of defects) {
      lines.push(
        `### [${defect.severity}] ${defect.title}`,
        "",
        `- Code: \`${defect.code}\``,
        `- Status: ${defect.status}`,
        `- Execution: \`${defect.executionId}\``,
        `- Goal: \`${defect.goalId}\``,
        "",
        defect.description,
        "",
        `- Expected: ${defect.expected}`,
        `- Actual: ${defect.actual}`,
        "",
      );
      if (defect.stepsToReproduce.length > 0) {
        lines.push("Steps to reproduce:", "");
        lines.push(
          ...defect.stepsToReproduce.map(
            (item, index) => `${index + 1}. ${item}`,
          ),
          "",
        );
      }
    }
  }

  lines.push("## Conversation", "");
  // The first prompt is also printed above, so skip the duplicated history row.
  const conversation = data.assistantMessages.filter(
    (message, index) =>
      !(index === 0 && message.role === "user" && message.content === test.prompt),
  );
  if (conversation.length === 0) {
    lines.push("_No chat messages recorded._", "");
  } else {
    for (const message of conversation) {
      lines.push(
        `### ${message.role === "user" ? "User" : "Assistant"} — ${formatDate(message.createdAt)}`,
        "",
        message.content,
        "",
      );
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
