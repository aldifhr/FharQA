export type PluginCategory =
  | "Testing"
  | "Performance"
  | "Integrations"
  | "Reporting";

export interface PluginDefinition {
  key: string;
  name: string;
  category: PluginCategory;
  version: string;
  description: string;
  permissions: string[];
  configHint: string;
  configPlaceholder: string;
}

export const PLUGIN_CATALOG: PluginDefinition[] = [
  {
    key: "playwright-traces",
    name: "Playwright traces",
    category: "Testing",
    version: "1.4.0",
    description:
      "Capture traces, video and screenshots for every automated run so failures can be replayed step by step.",
    permissions: ["artifacts:write", "runner:read"],
    configHint:
      "Optional JSON. Set retainOnPass to true to keep evidence from passing tests too.",
    configPlaceholder: '{ "retainOnPass": false }',
  },
  {
    key: "axe-accessibility",
    name: "axe accessibility",
    category: "Testing",
    version: "4.10.2",
    description:
      "Inject axe-core into browser sessions and flag WCAG 2.1 AA violations while the agent explores a page.",
    permissions: ["browser:read", "reports:write"],
    configHint:
      "Optional JSON. Narrow the ruleset with tags such as wcag2a, wcag2aa or best-practice.",
    configPlaceholder: '{ "tags": ["wcag2a", "wcag2aa"] }',
  },
  {
    key: "lighthouse",
    name: "Lighthouse audit",
    category: "Performance",
    version: "12.2.1",
    description:
      "Run Lighthouse against a tested URL and attach performance, accessibility and best-practice scores to the run.",
    permissions: ["browser:read", "reports:write"],
    configHint:
      "Optional JSON. Choose categories and a throttling preset for the audit.",
    configPlaceholder: '{ "categories": ["performance"], "preset": "desktop" }',
  },
  {
    key: "github-issues",
    name: "GitHub issues",
    category: "Integrations",
    version: "1.2.0",
    description:
      "File confirmed defects as GitHub issues and link them back to the failing case. Uses the GitHub connection from Connect tools.",
    permissions: ["issues:write", "repo:read"],
    configHint:
      "Optional. Default repository in owner/name form and labels applied to new defects.",
    configPlaceholder:
      '{ "repository": "acme/web", "labels": ["bug", "qa"] }',
  },
  {
    key: "slack-alerts",
    name: "Slack alerts",
    category: "Integrations",
    version: "1.0.3",
    description:
      "Post a message when a run fails or a suite drops below its pass-rate threshold.",
    permissions: ["webhook:send"],
    configHint:
      "Incoming webhook URL. Keep it project-specific so alerts land in the right channel.",
    configPlaceholder: "https://hooks.slack.com/services/…",
  },
  {
    key: "jira-defects",
    name: "Jira defects",
    category: "Integrations",
    version: "0.9.1",
    description:
      "Create Jira bugs from confirmed defects with priority, severity and evidence links pre-filled.",
    permissions: ["issues:write"],
    configHint:
      "Optional JSON. Set the project key, issue type and default priority for synced defects.",
    configPlaceholder:
      '{ "projectKey": "QA", "issueType": "Bug", "priority": "High" }',
  },
  {
    key: "allure-report",
    name: "Allure report",
    category: "Reporting",
    version: "3.0.0",
    description:
      "Turn Playwright results into an Allure HTML report with steps, attachments and history, served from the artifact folder.",
    permissions: ["artifacts:write", "runner:read"],
    configHint:
      "Optional JSON. Pick the report language and keep raw Allure results for trend history.",
    configPlaceholder: '{ "language": "en", "keepResults": true }',
  },
  {
    key: "json-export",
    name: "JSON export",
    category: "Reporting",
    version: "1.1.0",
    description:
      "Write a machine-readable summary of every completed run to the artifact folder for CI and dashboards.",
    permissions: ["artifacts:write"],
    configHint:
      "Optional JSON. Include raw steps and console logs in the exported payload.",
    configPlaceholder: '{ "includeSteps": true, "includeLogs": false }',
  },
];

export function findPlugin(key: string): PluginDefinition | undefined {
  return PLUGIN_CATALOG.find((plugin) => plugin.key === key);
}
