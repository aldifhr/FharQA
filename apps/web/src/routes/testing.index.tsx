import { createFileRoute, redirect } from "@tanstack/react-router";

// The old "Website testing" dashboard is retired: the session workspace at "/"
// is the single place to create and run website tests.
export const Route = createFileRoute("/testing/")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
