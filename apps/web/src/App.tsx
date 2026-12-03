import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Outlet, useLocation } from "@tanstack/react-router";
import { m, useAnimationControls, useReducedMotion } from "framer-motion";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  Button,
  ErrorNote,
  Field,
  Modal,
  TextInput,
  textareaClassName,
} from "./components/ui";
import { AppSidebar } from "./components/AppSidebar";
import { FolderPicker } from "./components/FolderPicker";
import { firstIssue, projectFormSchema, text } from "./lib/schemas";
import { runnerBaseUrl } from "./lib/format";
import { detectProject, type DetectedProject } from "./lib/fs";
import { Settings } from "./pages/Settings";
import { useUiStore } from "./stores/ui";

function RouteFade({ children }: { children: ReactNode }) {
  const location = useLocation();
  const controls = useAnimationControls();
  const reduce = useReducedMotion();
  const lastPath = useRef(location.pathname);

  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    if (reduce) {
      controls.set({ opacity: 1, y: 0 });
      return;
    }
    void controls.start({
      opacity: [0.7, 1],
      y: [6, 0],
      transition: { duration: 0.2, ease: "easeOut" },
    });
  }, [location.pathname, controls, reduce]);

  return (
    <m.div initial={false} animate={controls}>
      {children}
    </m.div>
  );
}

export function App() {
  const projects = useQuery(api.projects.list, {});
  const createProject = useMutation(api.projects.create);
  const {
    selectedProjectId,
    setSelectedProject,
    projectModal,
    closeProjectModal,
    settingsOpen,
    openSettings,
    closeSettings,
  } = useUiStore();

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<DetectedProject | null>(null);
  const [manual, setManual] = useState(false);
  const location = useLocation();
  const fullBleed =
    location.pathname === "/" ||
    location.pathname === "/new" ||
    location.pathname.startsWith("/session/");

  useEffect(() => {
    if (projectModal === "create") {
      setPickerOpen(false);
      setDetected(null);
      setManual(false);
      setError(null);
    }
  }, [projectModal]);

  useEffect(() => {
    if (!projects) return;
    if (selectedProjectId && projects.some((item) => item._id === selectedProjectId)) {
      return;
    }
    setSelectedProject(projects[0]?._id ?? null);
  }, [projects, selectedProjectId, setSelectedProject]);

  async function chooseFolder(path: string) {
    setPickerOpen(false);
    setDetecting(true);
    setError(null);
    try {
      const info = await detectProject(path);
      setDetected(info);
      setManual(false);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : String(caught);
      setError(
        `${message} — make sure the runner is online at ${runnerBaseUrl}.`,
      );
      setManual(true);
    } finally {
      setDetecting(false);
    }
  }

  function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = projectFormSchema.safeParse({
      name: text(data, "name"),
      description: text(data, "description"),
      rootPath: text(data, "rootPath") || undefined,
    });
    if (!payload.success) {
      setError(firstIssue(payload.error));
      return;
    }
    setBusy(true);
    setError(null);
    createProject(payload.data)
      .then((id) => {
        setSelectedProject(id);
        closeProjectModal();
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      )
      .finally(() => setBusy(false));
  }

  return (
    <div className="flex min-h-screen max-lg:flex-col">
      <AppSidebar />

      {fullBleed ? (
        <main className="min-w-0 flex-1">
          <RouteFade>
            <Outlet />
          </RouteFade>
        </main>
      ) : (
        <main className="w-full min-w-0 flex-1 px-8 pt-7 pb-[72px] max-lg:px-4 max-lg:pt-[18px] max-lg:pb-14 max-[480px]:px-3 max-[480px]:pt-3.5 max-[480px]:pb-12 min-[1800px]:mx-auto min-[1800px]:max-w-[1640px] min-[1800px]:px-10">
          <RouteFade>
            <Outlet />
          </RouteFade>
        </main>
      )}

      {settingsOpen ? <Settings open onClose={closeSettings} /> : null}

      {projectModal === "create" ? (
        <Modal
          title="New project"
          onClose={closeProjectModal}
          {...(pickerOpen || detected ? { wide: true } : {})}
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}

          {pickerOpen ? (
            <FolderPicker
              initialPath={detected?.rootPath}
              onSelect={(path) => void chooseFolder(path)}
              onClose={() => setPickerOpen(false)}
            />
          ) : detecting ? (
            <div className="flex flex-col items-center gap-2.5 px-4 py-[26px] text-center">
              <div className="grid size-[46px] place-items-center rounded-[14px] border border-line bg-soft text-xl text-brand">
                ◇
              </div>
              <h3 className="text-base font-semibold">Inspecting folder…</h3>
              <p className="max-w-[44ch] text-faint">
                Reading the project name and target URL.
              </p>
            </div>
          ) : detected ? (
            <>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-soft px-3 py-2.5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[11px] tracking-[0.06em] uppercase text-faint">
                    Folder
                  </span>
                  <code
                    className="overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap"
                    title={detected.rootPath}
                  >
                    {detected.rootPath}
                  </code>
                </div>
                <Button size="sm" onClick={() => setPickerOpen(true)}>
                  Change
                </Button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {!detected.hasPackageJson ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-warn/40 bg-card px-2 py-[3px] text-[11.5px] text-warn">
                    No package.json
                  </span>
                ) : null}
                {detected.hasGit ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-[3px] text-[11.5px] text-ink-2">
                    git
                  </span>
                ) : null}
              </div>
              <form
                key={detected.rootPath}
                id="project-form"
                className="mt-3.5 flex flex-col gap-[13px]"
                onSubmit={submitProject}
              >
                <input type="hidden" name="rootPath" value={detected.rootPath} />
                <Field label="Name">
                  <TextInput
                    name="name"
                    required
                    defaultValue={detected.name}
                  />
                </Field>
                <Field label="Description">
                  <textarea
                    name="description"
                    className={textareaClassName}
                    rows={2}
                  />
                </Field>
                <button type="submit" hidden />
              </form>
            </>
          ) : manual ? (
            <form
              id="project-form"
              className="flex flex-col gap-[13px]"
              onSubmit={submitProject}
            >
              <input type="hidden" name="rootPath" value="" />
              <Field label="Name">
                <TextInput name="name" required placeholder="Storefront" />
              </Field>
              <Field label="Description">
                <textarea
                  name="description"
                  className={textareaClassName}
                  rows={2}
                />
              </Field>
              <button type="submit" hidden />
            </form>
          ) : (
            <div className="flex flex-col items-center gap-2.5 px-4 py-[26px] text-center">
              <div className="grid size-[46px] place-items-center rounded-[14px] border border-line bg-soft text-xl text-brand">
                ▸
              </div>
              <h3 className="text-base font-semibold">
                Pick the project folder
              </h3>
              <p className="max-w-[44ch] text-faint">
                The runner reads the folder and fills in the project details for
                you.
              </p>
              <Button variant="primary" onClick={() => setPickerOpen(true)}>
                Choose folder
              </Button>
              <button
                type="button"
                className="cursor-pointer border-0 bg-none p-0 font-[inherit] text-faint underline underline-offset-2 hover:text-ink"
                onClick={() => setManual(true)}
              >
                Enter details manually
              </button>
            </div>
          )}

          {!pickerOpen && !detecting && (detected || manual) ? (
            <div className="-mx-[18px] -mb-[18px] mt-[18px] flex justify-end gap-2 border-t border-line px-[18px] py-[13px]">
              <Button onClick={closeProjectModal}>Cancel</Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  (
                    document.getElementById(
                      "project-form",
                    ) as HTMLFormElement | null
                  )?.requestSubmit()
                }
              >
                Create project
              </Button>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
