import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Search } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  TextInput,
  loadingClassName,
} from "../components/ui";
import { PluginPanel, type PluginRow } from "../components/PluginPanel";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui";

type Filter = "all" | "enabled" | "disabled";

export function Plugins() {
  const { selectedProjectId, openProjectModal, openSettings } = useUiStore();
  const plugins = useQuery(
    api.plugins.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const projectPlugins = useMemo<PluginRow[]>(
    () => (plugins ?? []).filter((plugin) => plugin.category !== "Integrations"),
    [plugins],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return projectPlugins.filter((plugin) => {
      if (filter === "enabled" && !plugin.enabled) return false;
      if (filter === "disabled" && plugin.enabled) return false;
      if (!term) return true;
      return [plugin.name, plugin.key, plugin.category, plugin.description]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [projectPlugins, filter, search]);

  if (!selectedProjectId) {
    return (
      <div data-testid="page-plugins">
        <PageHeader
          title="Plugins"
          subtitle="Extend what the QA agent can do for a project. Plugins are scoped to the selected project."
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
            Plugins are enabled per project, so pick or create one first.
          </EmptyState>
        </Card>
      </div>
    );
  }

  if (plugins === undefined) {
    return (
      <div data-testid="page-plugins">
        <PageHeader title="Plugins" />
        <div className={loadingClassName}>Loading plugins…</div>
      </div>
    );
  }

  const enabledCount = projectPlugins.filter((plugin) => plugin.enabled).length;

  return (
    <div data-testid="page-plugins">
      <PageHeader
        title="Plugins"
        subtitle="Extend what the QA agent can do for this project. Turn a plugin on, then tune it for the way your team tests."
        actions={
          <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-soft px-3 text-[12px] text-ink-2">
            <span className="size-[6px] rounded-full bg-up" />
            {enabledCount} of {projectPlugins.length} enabled
          </span>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[220px] flex-1 sm:max-w-[340px]">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search plugins…"
            aria-label="Search plugins"
            className="pl-8"
          />
        </label>
        <div
          className="flex items-center gap-0.5 rounded-lg border border-line bg-soft p-0.5"
          role="group"
          aria-label="Filter plugins"
        >
          {(
            [
              ["all", "All"],
              ["enabled", "Enabled"],
              ["disabled", "Disabled"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "h-[27px] cursor-pointer rounded-[6px] border-0 px-2.5 text-[12px] font-medium transition-colors",
                filter === value
                  ? "bg-card text-ink shadow-sm"
                  : "bg-transparent text-faint hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => openSettings()}
            className="cursor-pointer border-0 bg-transparent text-[12px] text-faint hover:text-ink"
          >
            Integrations live in Settings
          </button>
          <button
            type="button"
            onClick={() => openSettings("tools")}
            className="cursor-pointer border-0 bg-transparent text-[12px] text-faint hover:text-ink"
          >
            Manage connections ↗
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <Card>
          <EmptyState title="No plugins match">
            Try another search or switch the filter.
          </EmptyState>
        </Card>
      ) : (
        <PluginPanel plugins={visible} projectId={selectedProjectId} />
      )}
    </div>
  );
}
