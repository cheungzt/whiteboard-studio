import Dexie, { type EntityTable } from "dexie";
import type { Project, Scene, Take } from "./types";
import { toMobileRecordingMeta, type MobileRecordingMeta } from "./mobileRecording";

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
  mobileRecordings!: EntityTable<MobileRecordingMeta, "id">;
  mobileChunks!: EntityTable<{ id: string; recordingId: string; index: number; blob: Blob }, "id">;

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
    this.version(4).stores({
      scenes: "id, projectId, order, updatedAt",
      takes: "id, sceneId, createdAt",
      media: "id, createdAt",
      projects: "id, updatedAt",
      mobileRecordings: "id, createdAt",
    });
    this.version(5).stores({
      mobileChunks: "id, recordingId, [recordingId+index]",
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

export async function saveMobileRecording(take: Take) {
  const mediaId = `mobile-${take.id}`;
  const meta = toMobileRecordingMeta(take, mediaId);
  await db.transaction("rw", db.media, db.mobileRecordings, async () => {
    await db.media.put({
      id: mediaId,
      name: `take-one-${take.createdAt}`,
      mimeType: take.mimeType,
      sizeBytes: take.sizeBytes,
      createdAt: take.createdAt,
      blob: take.blob,
    });
    await db.mobileRecordings.put(meta);
  });
  return meta;
}

export const loadMobileRecordings = () => db.mobileRecordings.orderBy("createdAt").reverse().toArray();

export async function loadMobileRecordingBlob(recording: MobileRecordingMeta) {
  if (recording.chunked) {
    const chunks = await db.mobileChunks.where("recordingId").equals(recording.id).sortBy("index");
    return chunks.length ? new Blob(chunks.map((chunk) => chunk.blob), { type: recording.mimeType }) : undefined;
  }
  return (await db.media.get(recording.mediaId))?.blob;
}

export async function beginMobileRecording(recording: MobileRecordingMeta) {
  await db.mobileRecordings.put(recording);
}

export async function appendMobileChunk(recordingId: string, blob: Blob, index: number, durationMs: number) {
  await db.transaction("rw", db.mobileChunks, db.mobileRecordings, async () => {
    await db.mobileChunks.put({ id: `${recordingId}:${index}`, recordingId, index, blob });
    const meta = await db.mobileRecordings.get(recordingId);
    if (!meta) throw new Error("Missing recording");
    await db.mobileRecordings.update(recordingId, {
      sizeBytes: meta.sizeBytes + blob.size,
      durationMs,
      mimeType: blob.type || meta.mimeType,
    });
  });
}

export async function finishMobileRecording(id: string, durationMs: number) {
  await db.mobileRecordings.update(id, { incomplete: false, durationMs });
  return db.mobileRecordings.get(id);
}

export async function deleteMobileRecording(recording: MobileRecordingMeta) {
  await db.transaction("rw", db.media, db.mobileRecordings, db.mobileChunks, async () => {
    await db.media.delete(recording.mediaId);
    await db.mobileChunks.where("recordingId").equals(recording.id).delete();
    await db.mobileRecordings.delete(recording.id);
  });
}

export async function migrateLegacyMobileRecordings(sceneId: string) {
  if (await db.mobileRecordings.count()) return;
  const legacy = await loadTakes(sceneId);
  for (const take of legacy) await saveMobileRecording(take);
  if (legacy.length) await db.takes.bulkDelete(legacy.map((take) => take.id));
}
