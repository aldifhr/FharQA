import { createFileRoute } from "@tanstack/react-router";

import { TestPlans } from "../pages/TestPlans";

export const Route = createFileRoute("/test-plans/")({
  component: TestPlans,
});
