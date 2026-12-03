import { createFileRoute } from "@tanstack/react-router";

import { TestCases } from "../pages/TestCases";

export const Route = createFileRoute("/test-cases")({
  component: TestCases,
});
