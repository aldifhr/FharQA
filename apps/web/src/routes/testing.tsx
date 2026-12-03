import { createFileRoute, Outlet } from "@tanstack/react-router";

// Legacy /testing/new route. Sessions themselves open in the workspace at
// "/session/<id>", so the old /testing/$testId page is gone.
export const Route = createFileRoute("/testing")({
  component: () => <Outlet />,
});
