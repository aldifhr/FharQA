import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

import { AgentWorkspace } from "../pages/AgentWorkspace";

export const Route = createFileRoute("/new")({
  validateSearch: z.object({ testId: z.string().optional() }),
  // Old links pointed at "/new?testId=<id>". Sessions now live on their own
  // URL, so send those links there instead of leaving the id in the query.
  beforeLoad: ({ search }) => {
    if (search.testId) {
      throw redirect({
        to: "/session/$testId",
        params: { testId: search.testId },
        replace: true,
      });
    }
  },
  component: AgentWorkspace,
});
