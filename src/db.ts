import Dexie, { type EntityTable } from "dexie";
import type { Project, Scene, Take } from "./types";

type SceneRow = Scene & { order: number; updatedAt: number };
type TakeRow = Omit<Take, "blob"> & { blob: Blob };
export type LocalMedia = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  blob: Blob;
};

class StudioDatabase extends Dexie {
  scenes!: EntityTable<SceneRow, "id">;
  takes!: EntityTable<TakeRow, "id">;
  media!: EntityTable<LocalMedia, "id">;
  projects!: EntityTable<Project, "id">;

  constructor() {
    super("whiteboard-studio");
    this.version(1).stores({
      scenes: "id, projectId, order, updatedAt",
      takes: "id, sceneId, createdAt",
    });
    this.version(2).stores({
      scenes: "id, projectId, order, updatedAt",
      takes: "id, sceneId, createdAt",
      media: "id, createdAt",
    });
    this.version(3).stores({
      scenes: "id, projectId, order, updatedAt",
      takes: "id, sceneId, createdAt",
      media: "id, createdAt",
      projects: "id, updatedAt",
    });
  }
}

export const db = new StudioDatabase();

export async function saveScenes(scenes: Scene[]) {
  await db.transaction("rw", db.scenes, async () => {
    await db.scenes.clear();
    await db.scenes.bulkPut(
      scenes.map((scene, order) => ({
        ...scene,
        order,
        updatedAt: Date.now(),
      })),
    );
  });
}

export async function loadScenes() {
  return (await db.scenes.orderBy("order").toArray()).map(
    ({ order: _order, updatedAt: _updatedAt, ...scene }) => scene,
  );
}

export async function saveProjects(projects: Project[]) {
  await db.transaction("rw", db.projects, async () => {
    await db.projects.clear();
    await db.projects.bulkPut(projects);
  });
}

export async function saveWorkspace(scenes: Scene[], projects: Project[]) {
  await db.transaction("rw", db.scenes, db.projects, async () => {
    await db.scenes.clear();
    await db.projects.clear();
    const timestamp = Date.now();
    await db.scenes.bulkPut(scenes.map((scene, order) => ({
      ...scene,
      order,
      updatedAt: timestamp,
    })));
    await db.projects.bulkPut(projects);
  });
}

export async function loadProjects() {
  return (await db.projects.toArray()).sort((left, right) => left.createdAt - right.createdAt);
}

export const saveTake = (take: Take) => db.takes.put(take);
export const loadTakes = (sceneId: string) => db.takes.where("sceneId").equals(sceneId).reverse().sortBy("createdAt");
export const deleteTake = (id: string) => db.takes.delete(id);

export async function deleteTakesForScenes(sceneIds: string[]) {
  if (!sceneIds.length) return;
  await db.transaction("rw", db.takes, async () => {
    for (const sceneId of sceneIds) {
      await db.takes.where("sceneId").equals(sceneId).delete();
    }
  });
}

export async function saveLocalVideo(file: File) {
  const media: LocalMedia = {
    id: crypto.randomUUID(),
    name: file.name,
    mimeType: file.type || "video/mp4",
    sizeBytes: file.size,
    createdAt: Date.now(),
    blob: file,
  };
  await db.media.put(media);
  return media;
}

export const loadLocalMedia = (id: string) => db.media.get(id);
