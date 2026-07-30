import { create } from "zustand";
import { loadScenes, saveScenes } from "./db";
import type { Scene } from "./types";

const TYPOGRAPHY_DEFAULTS = {
  titleLineHeight: 1.05,
  bodyLineHeight: 1.35,
  textBlockGap: 1.5,
};

const makeScene = (index: number): Scene => ({
  id: crypto.randomUUID(),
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
  scenes: Scene[];
  activeId: string;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  addScene: () => void;
  removeScene: (id: string) => void;
  setActive: (id: string) => void;
  updateScene: (id: string, patch: Partial<Scene>) => void;
  reorderScene: (id: string, direction: -1 | 1) => void;
};

const first = makeScene(1);
let saveTimer: number | undefined;

const scheduleSave = (scenes: Scene[]) => {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveScenes(scenes), 350);
};

export const useStudioStore = create<StudioState>((set, get) => ({
  scenes: [first],
  activeId: first.id,
  hydrated: false,
  hydrate: async () => {
    const scenes = await loadScenes();
    if (scenes.length) {
      const normalized = scenes.map((scene) => ({ ...TYPOGRAPHY_DEFAULTS, ...scene }));
      set({ scenes: normalized, activeId: normalized[0].id, hydrated: true });
    }
    else {
      set({ hydrated: true });
      await saveScenes(get().scenes);
    }
  },
  addScene: () => {
    const next = makeScene(get().scenes.length + 1);
    const scenes = [...get().scenes, next];
    set({ scenes, activeId: next.id });
    scheduleSave(scenes);
  },
  removeScene: (id) => {
    if (get().scenes.length === 1) return;
    const scenes = get().scenes.filter((scene) => scene.id !== id);
    set({ scenes, activeId: get().activeId === id ? scenes[0].id : get().activeId });
    scheduleSave(scenes);
  },
  setActive: (activeId) => set({ activeId }),
  updateScene: (id, patch) => {
    const scenes = get().scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene));
    set({ scenes });
    scheduleSave(scenes);
  },
  reorderScene: (id, direction) => {
    const scenes = [...get().scenes];
    const from = scenes.findIndex((scene) => scene.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= scenes.length) return;
    [scenes[from], scenes[to]] = [scenes[to], scenes[from]];
    set({ scenes });
    scheduleSave(scenes);
  },
}));
