import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/test-plans")({
  component: () => <Outlet />,
});
