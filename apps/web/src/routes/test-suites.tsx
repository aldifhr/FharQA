import { createFileRoute } from "@tanstack/react-router";

import { TestSuites } from "../pages/TestSuites";

export const Route = createFileRoute("/test-suites")({
  component: TestSuites,
});
