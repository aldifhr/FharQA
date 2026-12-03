import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { GitBranch } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  loadingClassName,
} from "../components/ui";
import { timeAgo } from "../lib/format";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui";

type ToolDefinition = {
  id: "github";
  name: string;
  description: string;
  permissions: string[];
};

const TOOLS: ToolDefinition[] = [
  {
    id: "github",
    name: "GitHub",
    description:
      "Link repositories, issues and pull requests so the agent can file defects and open fixes without copy-paste.",
    permissions: ["repo", "read:user"],
  },
];

const COMING_SOON = ["Slack", "Jira", "Linear"];

function ToolStatus({ connected }: { connected: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium whitespace-nowrap",
        connected
          ? "border-up/25 bg-up/10 text-up"
          : "border-line bg-soft text-faint",
      )}
    >
      <span className="size-[5px] rounded-full bg-current" />
      {connected ? "Connected" : "Not connected"}
    </span>
  );
}

export function ToolsSection() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const project = useQuery(
    api.projects.get,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const connections = useQuery(
    api.tools.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const oauth = useQuery(api.tools.oauthConfig, {});
  const disconnect = useMutation(api.tools.disconnect);

  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; provider?: string }
        | null
        | undefined;
      if (data?.type === "fharqa:tool-connected") {
        setNotice(
          data.provider === "github"
            ? "GitHub connected for this project."
            : "Tool connected.",
        );
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  const github = connections?.find((row) => row.provider === "github");
  const connected = github?.status === "connected";
  const configured = oauth?.configured ?? false;

  const startGithubOauth = () => {
    if (!selectedProjectId || !oauth?.startUrl) return;
    const url = new URL(oauth.startUrl);
    url.searchParams.set("projectId", selectedProjectId);
    url.searchParams.set(
      "returnUrl",
      `${window.location.origin}/settings`,
    );
    const popup = window.open(
      url.toString(),
      "fharqa-github-oauth",
      "popup=yes,width=560,height=720",
    );
    if (!popup) window.location.href = url.toString();
  };

  const onDisconnect = async () => {
    if (!selectedProjectId) return;
    if (
      !window.confirm(
        `Disconnect GitHub for ${project?.name ?? "this project"}? The saved token will be deleted and the grant revoked.`,
      )
    ) {
      return;
    }
    await disconnect({ projectId: selectedProjectId, provider: "github" });
    setNotice(null);
  };

  return (
    <div
      role="tabpanel"
      id="settings-panel-tools"
      aria-labelledby="settings-tab-tools"
      tabIndex={0}
      data-testid="page-tools"
    >
      <header className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Tools</h1>
        <p className="mt-1 text-[13px] text-faint">
          Give the agent access to the tools your team already uses. Each
          connection is scoped to{" "}
          {project ? <span className="text-ink-2">{project.name}</span> : "the selected project"}{" "}
          and can be revoked at any time.
        </p>
      </header>

      {!selectedProjectId ? (
        <EmptyState
          title="No project selected"
          action={
            <Button variant="primary" onClick={openProjectModal}>
              Create a project
            </Button>
          }
        >
          Connections are scoped to a project. Pick or create one first.
        </EmptyState>
      ) : (
        <>
          {notice ? (
            <div className="mb-3.5 rounded-lg border border-up/25 bg-up/10 px-3 py-2 text-[12px] text-up">
              {notice}
            </div>
          ) : null}

          {connections === undefined ? (
            <div className={loadingClassName}>Loading connections…</div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {TOOLS.map((tool) => {
                const connection = tool.id === "github" ? github : undefined;
                const isConnected = Boolean(
                  connection && connection.status === "connected",
                );
                return (
                  <Card
                    key={tool.id}
                    className="flex flex-col gap-3.5"
                    data-testid={`tool-${tool.id}`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-soft text-ink">
                        {tool.id === "github" ? <GitBranch size={18} /> : null}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-semibold">
                            {tool.name}
                          </h2>
                          <ToolStatus connected={isConnected} />
                        </div>
                        <p className="m-0 text-[12px] leading-snug text-faint">
                          {tool.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {tool.permissions.map((permission) => (
                        <span
                          key={permission}
                          className="inline-flex h-[21px] items-center rounded-[5px] border border-line bg-soft px-1.5 font-mono text-[10.5px] text-faint"
                        >
                          {permission}
                        </span>
                      ))}
                    </div>

                    {isConnected && connection ? (
                      <div className="flex flex-col gap-0.5 rounded-lg border border-line bg-soft/60 px-2.5 py-2">
                        <span className="text-[12px] font-medium text-ink">
                          {connection.account
                            ? `@${connection.account}`
                            : "Account connected"}
                        </span>
                        <span className="text-[11px] text-faint">
                          {connection.connectedAt
                            ? `connected ${timeAgo(connection.connectedAt)}`
                            : "connected"}
                        </span>
                        {connection.error ? (
                          <span className="text-[11px] text-down">
                            {connection.error}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {!configured ? (
                      <div className="rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-2 text-[11px] leading-snug text-warn">
                        <strong className="font-semibold">
                          GitHub OAuth app not configured.
                        </strong>{" "}
                        {oauth === undefined
                          ? "Checking configuration…"
                          : `Set ${oauth.missing.join(", ")} on the Convex deployment.`}
                        {oauth?.redirectUri ? (
                          <div className="mt-1 font-mono text-[10.5px] break-all text-ink-2">
                            Callback URL: {oauth.redirectUri}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="mt-auto flex items-center justify-end gap-2">
                      {isConnected ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void onDisconnect()}
                          >
                            Disconnect
                          </Button>
                          <Button
                            size="sm"
                            disabled={!configured}
                            onClick={startGithubOauth}
                          >
                            Reconnect
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!configured}
                          onClick={startGithubOauth}
                        >
                          Connect with GitHub
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}

              <Card className="border-dashed bg-transparent shadow-none">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="text-[13px] font-semibold text-ink-2">
                      Coming next
                    </h2>
                    <p className="m-0 text-[11.5px] text-faint">
                      {COMING_SOON.join(" · ")}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-faint">
                    Soon
                  </span>
                </div>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
