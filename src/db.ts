import Dexie, { type EntityTable } from "dexie";
import type { Scene, Take } from "./types";

type SceneRow = Scene & { projectId: string; order: number; updatedAt: number };
type TakeRow = Omit<Take, "blob"> & { blob: Blob };

class StudioDatabase extends Dexie {
  scenes!: EntityTable<SceneRow, "id">;
  takes!: EntityTable<TakeRow, "id">;

  constructor() {
    super("whiteboard-studio");
    this.version(1).stores({
      scenes: "id, projectId, order, updatedAt",
      takes: "id, sceneId, createdAt",
    });
  }
}

export const db = new StudioDatabase();

export async function saveScenes(scenes: Scene[]) {
  await db.transaction("rw", db.scenes, async () => {
    await db.scenes.bulkPut(
      scenes.map((scene, order) => ({
        ...scene,
        projectId: "local-default",
        order,
        updatedAt: Date.now(),
      })),
    );
  });
}

export async function loadScenes() {
  return (await db.scenes.where("projectId").equals("local-default").sortBy("order")).map(
    ({ projectId: _projectId, order: _order, updatedAt: _updatedAt, ...scene }) => scene,
  );
}

export const saveTake = (take: Take) => db.takes.put(take);
export const loadTakes = (sceneId: string) => db.takes.where("sceneId").equals(sceneId).reverse().sortBy("createdAt");
export const deleteTake = (id: string) => db.takes.delete(id);

