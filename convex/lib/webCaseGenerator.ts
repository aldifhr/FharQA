import type { WebTestType } from "./webValidators";

export interface ObservedInput {
  label: string;
  type: string;
  name: string;
  required: boolean;
  placeholder?: string;
}

export interface ObservedForm {
  action: string;
  method: string;
  fields: number;
  submitLabel?: string;
}

export interface ObservedPage {
  url: string;
  title: string;
  status: number;
  depth: number;
  accessible: boolean;
  note?: string;
  headings: string[];
  links: Array<{ text: string; href: string; external: boolean }>;
  buttons: string[];
  inputs: ObservedInput[];
  forms: ObservedForm[];
}

export interface GeneratedStep {
  action:
    | "goto"
    | "fill"
    | "click"
    | "press"
    | "select"
    | "wait"
    | "expect_visible"
    | "expect_not_visible"
    | "expect_text"
    | "expect_url"
    | "expect_title"
    | "expect_attribute"
    | "expect_status";
  target?: string;
  value?: string;
  expected?: string;
  description?: string;
}

export interface GeneratedCase {
  scenario: string;
  description: string;
  preconditions?: string;
  steps: GeneratedStep[];
  testData?: string;
  expectedResult: string;
  priority: "low" | "medium" | "high" | "critical";
  testType: WebTestType;
  observations: string[];
}

const MAX_CASES = 24;

function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return "/";
  }
}

function labelOf(page: ObservedPage): string {
  return page.headings[0] ?? page.title ?? pathOf(page.url);
}

function verification(
  page: ObservedPage,
): GeneratedStep[] {
  const steps: GeneratedStep[] = [
    {
      action: "expect_url",
      value: pathOf(page.url).split("?")[0],
      expected: `URL remains on ${pathOf(page.url)}`,
      description: "Verify the browser stayed on the observed page.",
    },
  ];
  if (page.title) {
    steps.push({
      action: "expect_title",
      value: page.title,
      expected: `Page title contains "${page.title}"`,
      description: "Verify the observed page title is rendered.",
    });
  }
  return steps;
}

function gotoStep(page: ObservedPage): GeneratedStep {
  return {
    action: "goto",
    target: page.url,
    expected: `Open ${page.url}`,
    description: `Navigate to ${pathOf(page.url)}.`,
  };
}

function formSelector(input: ObservedInput): string {
  if (input.name) return `input[name="${input.name}"]`;
  return `input[type="${input.type || "text"}"]`;
}

/**
 * Deterministic, observation-only case generator. It is used when no LLM key
 * is configured (or the provider fails) and always produces cases that are
 * grounded in the pages, forms, and controls captured by Playwright.
 */
export function generateCasesFromObservations(
  pages: ObservedPage[],
  testingTypes: WebTestType[],
): GeneratedCase[] {
  const accessible = pages.filter((page) => page.accessible);
  if (accessible.length === 0) return [];
  const types = new Set(testingTypes);
  const cases: GeneratedCase[] = [];
  const home = accessible[0];

  const push = (item: GeneratedCase) => {
    if (cases.length >= MAX_CASES) return;
    cases.push(item);
  };

  if (types.has("positive") || types.has("functional")) {
    push({
      scenario: `Homepage loads successfully (${labelOf(home)})`,
      description: `Open the configured target URL and verify the observed home page is rendered. This case is based on the captured title "${home.title}".`,
      preconditions: "The target website is reachable from the runner.",
      steps: [gotoStep(home), ...verification(home)],
      expectedResult: `The home page responds successfully and shows "${home.title || pathOf(home.url)}".`,
      priority: "critical",
      testType: types.has("functional") ? "functional" : "positive",
      observations: [home.url],
    });
  }

  if (types.has("navigation")) {
    for (const page of accessible.slice(1, 5)) {
      push({
        scenario: `Navigate to ${labelOf(page).slice(0, 80)}`,
        description: `Use the direct URL discovered during exploration (depth ${page.depth}) to verify the page can be reached.`,
        preconditions: "The website is available and the user has the same access as the exploration session.",
        steps: [gotoStep(page), ...verification(page)],
        expectedResult: `The page loads without an error and the title remains "${page.title || pathOf(page.url)}".`,
        priority: "high",
        testType: "navigation",
        observations: [page.url],
      });
    }
  }

  if (types.has("ui")) {
    for (const page of accessible.slice(0, 4)) {
      const heading = page.headings[0];
      const control = page.buttons[0] ?? page.links[1]?.text;
      const steps: GeneratedStep[] = [gotoStep(page)];
      if (heading) {
        steps.push({
          action: "expect_text",
          value: heading,
          expected: `Heading "${heading}" is visible`,
          description: `Verify the observed heading "${heading}" renders.`,
        });
      }
      if (control) {
        steps.push({
          action: "expect_visible",
          target: `text=${control}`,
          expected: `Control "${control}" is visible`,
          description: `Verify the observed control "${control}" renders.`,
        });
      }
      steps.push(...verification(page));
      push({
        scenario: `UI elements render on ${labelOf(page).slice(0, 70)}`,
        description: `Verify the key heading and control captured on ${pathOf(page.url)} are visible.`,
        steps,
        expectedResult: `The observed UI elements on ${pathOf(page.url)} are visible.`,
        priority: "medium",
        testType: "ui",
        observations: [page.url],
      });
    }
  }

  if (
    types.has("form_validation") ||
    types.has("boundary") ||
    types.has("functional")
  ) {
    const formPages = accessible.filter((page) => page.inputs.length > 0).slice(0, 4);
    for (const page of formPages) {
      const required = page.inputs.find((input) => input.required) ?? page.inputs[0];
      const steps: GeneratedStep[] = [
        gotoStep(page),
        {
          action: "expect_visible",
          target: `form`,
          expected: "The observed form is visible",
          description: "Verify the form element is present.",
        },
        {
          action: "expect_visible",
          target: formSelector(required),
          expected: `Field "${required.label}" is visible`,
          description: `Verify the observed field "${required.label}" exists.`,
        },
      ];
      if (required.required) {
        steps.push({
          action: "expect_attribute",
          target: formSelector(required),
          value: "required",
          expected: "The observed required field keeps its required constraint",
          description: "Verify the required attribute was not removed in this build.",
        });
      } else {
        steps.push(...verification(page));
      }
      push({
        scenario: `Form fields are present on ${labelOf(page).slice(0, 65)}`,
        description: `The exploration found ${page.forms.length} form(s) and ${page.inputs.length} input(s) on this page. This case verifies the form contract without submitting data.`,
        preconditions: "No form is submitted; this check only verifies field presence and constraints.",
        steps,
        expectedResult: `The form and the observed field "${required.label}" render with the expected constraints.`,
        priority: required.required ? "high" : "medium",
        testType: types.has("boundary") && !types.has("form_validation")
          ? "boundary"
          : "form_validation",
        observations: [page.url],
      });
    }
  }

  if (types.has("authentication")) {
    const loginPage = accessible.find(
      (page) =>
        page.inputs.some((input) => input.type === "password") ||
        /login|signin|sign-in|auth/i.test(page.url),
    );
    if (loginPage) {
      const passwordInput = loginPage.inputs.find((input) => input.type === "password");
      const userInput = loginPage.inputs.find(
        (input) =>
          input.type === "email" ||
          /user|email|login/i.test(`${input.name} ${input.label}`),
      );
      const steps: GeneratedStep[] = [
        gotoStep(loginPage),
        {
          action: "expect_visible",
          target: "input[type=\"password\"]",
          expected: "Password field is visible",
          description: "Verify the observed login form renders.",
        },
      ];
      if (userInput) {
        steps.push({
          action: "expect_visible",
          target: formSelector(userInput),
          expected: `Username field "${userInput.label}" is visible`,
          description: "Verify the observed username/email field renders.",
        });
      }
      steps.push(...verification(loginPage));
      push({
        scenario: "Login form exposes the expected credentials fields",
        description: "Verify the login form discovered during exploration is rendered. Credentials are never written to test artifacts; authenticated execution uses the encrypted session configured on the test.",
        preconditions: "Credentials are configured in the website test and are resolved by the runner at execution time.",
        steps,
        testData: passwordInput
          ? `username={{credentials.username}} · password={{credentials.password}}`
          : undefined,
        expectedResult: "The login form renders the observed username and password fields.",
        priority: "critical",
        testType: "authentication",
        observations: [loginPage.url],
      });
    }
  }

  if (types.has("negative") || types.has("error_handling")) {
    const missingPath = `/__fharqa_missing_${Date.now().toString(36)}`;
    const base = new URL(home.url);
    base.pathname = missingPath;
    push({
      scenario: "Unknown route returns a handled response",
      description: "Request a route that was not discovered during exploration and verify the site responds with a handled not-found state instead of a server error.",
      steps: [
        {
          action: "goto",
          target: base.toString(),
          expected: `Open ${missingPath}`,
          description: "Request a non-existent route on the allowed domain.",
        },
        {
          action: "expect_status",
          value: "404",
          expected: "The server responds with HTTP 404",
          description: "Verify the response status is 404.",
        },
      ],
      expectedResult: "The unknown route returns HTTP 404 (or the expected not-found handling) without a 5xx server error.",
      priority: "medium",
      testType: types.has("negative") ? "negative" : "error_handling",
      observations: [base.toString()],
    });
  }

  return cases;
}
