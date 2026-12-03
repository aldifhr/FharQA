import { createFileRoute } from "@tanstack/react-router";

import { TestingNew } from "../pages/TestingNew";

export const Route = createFileRoute("/testing/new")({
  component: TestingNew,
});
