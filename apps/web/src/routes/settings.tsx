import { createFileRoute, redirect } from "@tanstack/react-router";

import { useUiStore } from "../stores/ui";

export const Route = createFileRoute("/settings")({
  beforeLoad: () => {
    useUiStore.getState().openSettings();
    throw redirect({ to: "/" });
  },
});
