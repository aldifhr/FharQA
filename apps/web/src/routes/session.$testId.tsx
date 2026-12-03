import { createFileRoute, redirect } from "@tanstack/react-router";

import { AgentWorkspace } from "../pages/AgentWorkspace";

export const Route = createFileRoute("/session/$testId")({
  beforeLoad: ({ params }) => {
    if (!/^[a-z0-9]{32}$/.test(params.testId)) {
      throw redirect({ to: "/" });
    }
  },
  component: SessionWorkspace,
});

function SessionWorkspace() {
  const { testId } = Route.useParams();
  return <AgentWorkspace sessionId={testId} />;
}
