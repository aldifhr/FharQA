import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button, Card, EmptyState, PageHeader } from "../components/ui";
import { WebTestForm, type WebTestPayload } from "../testing/WebTestForm";
import { useUiStore } from "../stores/ui";

export function TestingNew() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const createTest = useMutation(api.webTests.createTest);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!selectedProjectId) {
    return (
      <div data-testid="page-testing-new">
        <PageHeader
          title="New website test"
          subtitle="Configure the website target, scope and authentication."
        />
        <Card>
          <EmptyState
            title="No project selected"
            action={
              <Button variant="primary" onClick={openProjectModal}>
                Create a project
              </Button>
            }
          >
            Website tests belong to a project.
          </EmptyState>
        </Card>
      </div>
    );
  }

  async function submit(payload: WebTestPayload) {
    if (!payload.auth) {
      setError("Choose an authentication type before saving.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!selectedProjectId) throw new Error("Select a project first.");
      const id = await createTest({
        projectId: selectedProjectId,
        name: payload.name,
        url: payload.url,
        environment: payload.environment,
        description: payload.description,
        auth: payload.auth,
        scope: payload.scope,
        testingTypes: payload.testingTypes,
      });
      navigate({ to: "/session/$testId", params: { testId: id } });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="page-testing-new" className="mx-auto max-w-[860px]">
      <PageHeader
        title="New website test"
        subtitle="The runner will use these limits and credentials. Secrets are encrypted at rest and never included in AI prompts, logs, reports or screenshots."
        actions={
          <Button onClick={() => navigate({ to: "/testing" })}>Back to website tests</Button>
        }
      />
      <Card>
        <WebTestForm
          projectId={selectedProjectId}
          submitLabel="Create website test"
          busy={busy}
          error={error}
          onSubmit={submit}
          onCancel={() => navigate({ to: "/testing" })}
        />
      </Card>
    </div>
  );
}
