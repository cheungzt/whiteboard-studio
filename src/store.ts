import { create } from "zustand";
import { deleteTakesForScenes, loadProjects, loadScenes, saveWorkspace } from "./db";
import type { Project, Scene } from "./types";

const DEFAULT_PROJECT_ID = "local-default";

const TYPOGRAPHY_DEFAULTS = {
  titleLineHeight: 1.05,
  bodyLineHeight: 1.35,
  textBlockGap: 1.5,
  titleFontSize: 4.5,
  bodyFontSize: 2.2,
  titlePositionX: 6,
  titlePositionY: 15,
  bodyPositionX: 6,
  bodyPositionY: 23,
};

const makeScene = (index: number, projectId: string): Scene => ({
  id: crypto.randomUUID(),
  projectId,
  title: `分镜 ${index}`,
  script: "",
  headline: index === 1 ? "把复杂的事，讲清楚。" : "",
  body: index === 1 ? "在白板上画出你的思路 / Draw your thinking." : "",
  theme: "business",
  titleCjk: "smiley",
  titleLatin: "oswald",
  bodyCjk: "lxgw-wenkai",
  bodyLatin: "architects",
  ...TYPOGRAPHY_DEFAULTS,
});

type StudioState = {
  projects: Project[];
  activeProjectId: string;
  scenes: Scene[];
  activeId: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  addProject: () => void;
  removeProject: (id: string) => void;
  renameProject: (id: string, name: string) => void;
  setActiveProject: (id: string) => void;
  addScene: () => void;
  removeScene: (id: string) => void;
  setActive: (id: string) => void;
  updateScene: (id: string, patch: Partial<Scene>) => void;
  reorderScene: (id: string, direction: -1 | 1) => void;
};

const now = Date.now();
const defaultProject: Project = {
  id: DEFAULT_PROJECT_ID,
  name: "我的项目",
  createdAt: now,
  updatedAt: now,
};
const first = makeScene(1, DEFAULT_PROJECT_ID);
let saveTimer: number | undefined;

const scheduleSave = (scenes: Scene[], projects: Project[]) => {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void saveWorkspace(scenes, projects).catch((error) => {
      console.error("保存项目失败", error);
    });
  }, 350);
};

export const useStudioStore = create<StudioState>((set, get) => ({
  projects: [defaultProject],
  activeProjectId: defaultProject.id,
  scenes: [first],
  activeId: first.id,
  hydrated: false,
  hydrate: async () => {
    const [storedScenes, storedProjects] = await Promise.all([loadScenes(), loadProjects()]);
    const normalizedScenes = storedScenes.map((scene) => ({
      ...TYPOGRAPHY_DEFAULTS,
      ...scene,
      projectId: scene.projectId || DEFAULT_PROJECT_ID,
    }));
    const projectIds = [...new Set(normalizedScenes.map((scene) => scene.projectId))];
    const storedProjectIds = new Set(storedProjects.map((project) => project.id));
    const missingProjects = projectIds
      .filter((id) => !storedProjectIds.has(id))
      .map((id, index) => ({
        id,
        name: storedProjects.length + index === 0 ? "我的项目" : `项目 ${storedProjects.length + index + 1}`,
        createdAt: now + index,
        updatedAt: now + index,
      }));
    const projects = storedProjects.length || missingProjects.length
      ? [...storedProjects, ...missingProjects]
      : [defaultProject];
    const scenes = normalizedScenes.length ? normalizedScenes : [makeScene(1, projects[0].id)];
    set({
      projects,
      activeProjectId: scenes[0].projectId,
      scenes,
      activeId: scenes[0].id,
      hydrated: true,
    });
    await saveWorkspace(scenes, projects);
  },
  addProject: () => {
    const timestamp = Date.now();
    const project: Project = {
      id: crypto.randomUUID(),
      name: `项目 ${get().projects.length + 1}`,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const scene = makeScene(1, project.id);
    const projects = [...get().projects, project];
    const scenes = [...get().scenes, scene];
    set({ projects, scenes, activeProjectId: project.id, activeId: scene.id });
    scheduleSave(scenes, projects);
  },
  removeProject: (id) => {
    const removedSceneIds = get().scenes
      .filter((scene) => scene.projectId === id)
      .map((scene) => scene.id);
    let projects = get().projects.filter((project) => project.id !== id);
    let scenes = get().scenes.filter((scene) => scene.projectId !== id);
    if (!projects.length) {
      const timestamp = Date.now();
      const replacement: Project = {
        id: crypto.randomUUID(),
        name: "我的项目",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      projects = [replacement];
      scenes = [makeScene(1, replacement.id)];
    }
    const activeProjectId = get().activeProjectId === id
      ? projects[0].id
      : get().activeProjectId;
    const nextProject = projects.find((project) => project.id === activeProjectId) ?? projects[0];
    const nextScene = scenes.find((scene) => scene.projectId === nextProject.id)
      ?? makeScene(1, nextProject.id);
    if (!scenes.some((scene) => scene.id === nextScene.id)) scenes = [...scenes, nextScene];
    const activeId = removedSceneIds.includes(get().activeId) ? nextScene.id : get().activeId;
    set({ projects, scenes, activeProjectId: nextProject.id, activeId });
    scheduleSave(scenes, projects);
    void deleteTakesForScenes(removedSceneIds).catch((error) => {
      console.error("删除项目录制文件失败", error);
    });
  },
  renameProject: (id, name) => {
    const projects = get().projects.map((project) => project.id === id
      ? { ...project, name: name || "未命名项目", updatedAt: Date.now() }
      : project);
    set({ projects });
    scheduleSave(get().scenes, projects);
  },
  setActiveProject: (activeProjectId) => {
    const firstScene = get().scenes.find((scene) => scene.projectId === activeProjectId);
    if (!firstScene) return;
    set({ activeProjectId, activeId: firstScene.id });
  },
  addScene: () => {
    const projectScenes = get().scenes.filter((scene) => scene.projectId === get().activeProjectId);
    const next = makeScene(projectScenes.length + 1, get().activeProjectId);
    const scenes = [...get().scenes, next];
    set({ scenes, activeId: next.id });
    scheduleSave(scenes, get().projects);
  },
  removeScene: (id) => {
    const target = get().scenes.find((scene) => scene.id === id);
    if (!target) return;
    const projectScenes = get().scenes.filter((scene) => scene.projectId === target.projectId);
    if (projectScenes.length === 1) return;
    const scenes = get().scenes.filter((scene) => scene.id !== id);
    const fallback = scenes.find((scene) => scene.projectId === target.projectId)!;
    set({ scenes, activeId: get().activeId === id ? fallback.id : get().activeId });
    scheduleSave(scenes, get().projects);
    void deleteTakesForScenes([id]).catch((error) => {
      console.error("删除分镜录制文件失败", error);
    });
  },
  setActive: (activeId) => set({ activeId }),
  updateScene: (id, patch) => {
    const scenes = get().scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene));
    set({ scenes });
    scheduleSave(scenes, get().projects);
  },
  reorderScene: (id, direction) => {
    const scenes = [...get().scenes];
    const from = scenes.findIndex((scene) => scene.id === id);
    if (from < 0) return;
    const sameProjectIndexes = scenes
      .map((scene, index) => scene.projectId === scenes[from].projectId ? index : -1)
      .filter((index) => index >= 0);
    const localIndex = sameProjectIndexes.indexOf(from);
    const to = sameProjectIndexes[localIndex + direction];
    if (to === undefined) return;
    [scenes[from], scenes[to]] = [scenes[to], scenes[from]];
    set({ scenes });
    scheduleSave(scenes, get().projects);
  },
}));
