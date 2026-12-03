import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Id } from "@convex/_generated/dataModel";

export type ProjectModal = "create" | null;

export type SettingsSection =
  | "provider"
  | "project"
  | "integrations"
  | "tools"
  | "runner"
  | "appearance";

interface UiState {
  selectedProjectId: Id<"projects"> | null;
  projectModal: ProjectModal;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  thinkingTestIds: Id<"webTests">[];
  setSelectedProject: (projectId: Id<"projects"> | null) => void;
  startThinking: (testId: Id<"webTests">) => void;
  stopThinking: (testId: Id<"webTests">) => void;
  openProjectModal: () => void;
  closeProjectModal: () => void;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSection) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      selectedProjectId: null,
      projectModal: null,
      settingsOpen: false,
      settingsSection: "provider",
      thinkingTestIds: [],
      setSelectedProject: (projectId) => set({ selectedProjectId: projectId }),
      startThinking: (testId) =>
        set((state) =>
          state.thinkingTestIds.includes(testId)
            ? state
            : { thinkingTestIds: [...state.thinkingTestIds, testId] },
        ),
      stopThinking: (testId) =>
        set((state) =>
          state.thinkingTestIds.includes(testId)
            ? {
                thinkingTestIds: state.thinkingTestIds.filter(
                  (item) => item !== testId,
                ),
              }
            : state,
        ),
      openProjectModal: () => set({ projectModal: "create" }),
      closeProjectModal: () => set({ projectModal: null }),
      openSettings: (section = "provider") =>
        set({ settingsOpen: true, settingsSection: section }),
      closeSettings: () =>
        set({ settingsOpen: false, settingsSection: "provider" }),
      setSettingsSection: (section) => set({ settingsSection: section }),
    }),
    {
      name: "fharqa-ui",
      partialize: (state) => ({
        selectedProjectId: state.selectedProjectId,
      }),
    },
  ),
);
