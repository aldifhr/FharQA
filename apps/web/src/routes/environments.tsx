import { createFileRoute } from "@tanstack/react-router";

import { Environments } from "../pages/Environments";

export const Route = createFileRoute("/environments")({
  component: Environments,
});
