import { createFileRoute } from "@tanstack/react-router";

import { TestPlanDetail } from "../pages/TestPlanDetail";

export const Route = createFileRoute("/test-plans/$planId")({
  component: TestPlanDetail,
});
