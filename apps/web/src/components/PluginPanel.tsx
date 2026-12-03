import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import {
  BarChart3,
  Bug,
  FileJson,
  Gauge,
  GitBranch,
  MessageSquare,
  Puzzle,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  Modal,
  textareaClassName,
} from "./ui";
import { timeAgo } from "../lib/format";
import { cn } from "../lib/utils";

export type PluginRow = {
  key: string;
  name: string;
  category: string;
  version: string;
  description: string;
  permissions: string[];
  configHint: string;
  configPlaceholder: string;
  enabled: boolean;
  config: string | null;
  updatedAt: number | null;
};

const ICONS: Record<string, LucideIcon> = {
  "playwright-traces": FileJson,
  "axe-accessibility": ShieldCheck,
  lighthouse: Gauge,
  "github-issues": GitBranch,
  "slack-alerts": MessageSquare,
  "jira-defects": Bug,
  "json-export": FileJson,
  "allure-report": BarChart3,
};

function PluginIcon({ pluginKey }: { pluginKey: string }) {
  const Icon = ICONS[pluginKey] ?? Puzzle;
  return <Icon size={18} />;
}

function Toggle({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative h-[23px] w-[40px] shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked
          ? "border-brand bg-brand"
          : "border-line-strong bg-soft hover:border-faint",
      )}
    >
      <span
        className={cn(
          "absolute top-[2px] size-[17px] rounded-full shadow-sm transition-[left]",
          checked ? "left-[20px] bg-on-brand" : "left-[2px] bg-card",
        )}
      />
    </button>
  );
}

export function PluginPanel({
  plugins,
  projectId,
  compact = false,
}: {
  plugins: PluginRow[];
  projectId: Id<"projects">;
  compact?: boolean;
}) {
  const setEnabled = useMutation(api.plugins.setEnabled);
  const updateConfig = useMutation(api.plugins.updateConfig);

  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<PluginRow | null>(null);
  const [config, setConfig] = useState("");

  const openConfig = (plugin: PluginRow) => {
    setEditing(plugin);
    setConfig(plugin.config ?? "");
    setModalError(null);
  };

  const closeConfig = () => {
    if (saving) return;
    setEditing(null);
    setConfig("");
    setModalError(null);
  };

  useEffect(() => {
    if (!editing) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      if (!saving) {
        setEditing(null);
        setConfig("");
        setModalError(null);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [editing, saving]);

  const onToggle = async (plugin: PluginRow) => {
    if (busyKey) return;
    setBusyKey(plugin.key);
    setError(null);
    try {
      await setEnabled({
        projectId,
        key: plugin.key,
        enabled: !plugin.enabled,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusyKey(null);
    }
  };

  const onSaveConfig = async () => {
    if (!editing) return;
    setSaving(true);
    setModalError(null);
    try {
      await updateConfig({
        projectId,
        key: editing.key,
        config: config.trim() || undefined,
      });
      setEditing(null);
      setConfig("");
    } catch (caught) {
      setModalError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div
        className={cn(
          "grid gap-3.5",
          compact ? "grid-cols-1" : "grid-cols-2 max-[980px]:grid-cols-1",
        )}
      >
        {plugins.map((plugin) => (
          <Card
            key={plugin.key}
            className="flex flex-col gap-3.5"
            data-testid={`plugin-${plugin.key}`}
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-xl border transition-colors",
                  plugin.enabled
                    ? "border-brand/25 bg-brand/10 text-brand"
                    : "border-line bg-soft text-ink-2",
                )}
              >
                <PluginIcon pluginKey={plugin.key} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold">{plugin.name}</h2>
                  <span
                    className={cn(
                      "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium whitespace-nowrap",
                      plugin.enabled
                        ? "border-up/25 bg-up/10 text-up"
                        : "border-line bg-soft text-faint",
                    )}
                  >
                    <span className="size-[5px] rounded-full bg-current" />
                    {plugin.enabled ? "Enabled" : "Disabled"}
                  </span>
                </div>
                <p className="m-0 text-[12px] leading-snug text-faint">
                  {plugin.description}
                </p>
              </div>
              <Toggle
                checked={plugin.enabled}
                disabled={busyKey === plugin.key}
                label={`${plugin.enabled ? "Disable" : "Enable"} ${plugin.name}`}
                onChange={() => void onToggle(plugin)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex h-[21px] items-center rounded-[5px] border border-line bg-soft px-1.5 text-[10.5px] font-medium text-faint">
                {plugin.category}
              </span>
              <span className="inline-flex h-[21px] items-center rounded-[5px] border border-line bg-soft px-1.5 font-mono text-[10.5px] text-faint">
                v{plugin.version}
              </span>
              {plugin.permissions.map((permission) => (
                <span
                  key={permission}
                  className="inline-flex h-[21px] items-center rounded-[5px] border border-line bg-soft px-1.5 font-mono text-[10.5px] text-faint"
                >
                  {permission}
                </span>
              ))}
            </div>

            {plugin.enabled && (plugin.config || plugin.updatedAt) ? (
              <div className="flex flex-col gap-0.5 rounded-lg border border-line bg-soft/60 px-2.5 py-2">
                <span className="text-[12px] font-medium text-ink">
                  {plugin.config ? "Configured" : "Using defaults"}
                </span>
                <span className="text-[11px] text-faint">
                  {plugin.updatedAt
                    ? `updated ${timeAgo(plugin.updatedAt)}`
                    : "no changes yet"}
                </span>
              </div>
            ) : null}

            <div className="mt-auto flex items-center justify-end gap-2">
              {plugin.enabled ? (
                <Button
                  size="sm"
                  onClick={() => openConfig(plugin)}
                  data-testid={`plugin-${plugin.key}-configure`}
                >
                  Configure
                </Button>
              ) : (
                <span className="text-[11.5px] text-faint">
                  Enable to configure
                </span>
              )}
            </div>
          </Card>
        ))}
      </div>

      {editing ? (
        <Modal
          wide
          title={`Configure ${editing.name}`}
          onClose={closeConfig}
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={closeConfig} disabled={saving}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => void onSaveConfig()}
                disabled={saving}
              >
                {saving ? "Saving…" : "Save configuration"}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3.5">
            {modalError ? <ErrorNote>{modalError}</ErrorNote> : null}
            <p className="m-0 text-[12.5px] leading-snug text-faint">
              {editing.description}
            </p>
            <Field label="Configuration" hint={editing.configHint}>
              <textarea
                value={config}
                onChange={(event) => setConfig(event.target.value)}
                rows={8}
                spellCheck={false}
                placeholder={editing.configPlaceholder}
                className={cn(textareaClassName, "font-mono text-[12px]")}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] text-faint">Requires</span>
              {editing.permissions.map((permission) => (
                <span
                  key={permission}
                  className="inline-flex h-[21px] items-center rounded-[5px] border border-line bg-soft px-1.5 font-mono text-[10.5px] text-faint"
                >
                  {permission}
                </span>
              ))}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
