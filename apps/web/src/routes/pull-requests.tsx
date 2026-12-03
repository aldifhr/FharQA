import { createFileRoute } from "@tanstack/react-router";

import { PullRequests } from "../pages/PullRequests";

export const Route = createFileRoute("/pull-requests")({
  component: PullRequests,
});
