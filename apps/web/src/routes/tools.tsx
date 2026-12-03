import { createFileRoute, redirect } from "@tanstack/react-router";

import { useUiStore } from "../stores/ui";

export const Route = createFileRoute("/tools")({
  beforeLoad: () => {
    useUiStore.getState().openSettings("tools");
    throw redirect({ to: "/" });
  },
});
