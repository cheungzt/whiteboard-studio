import type { Take } from "./types";

export type MobileRecordingMeta = Pick<
  Take,
  "id" | "createdAt" | "durationMs" | "mimeType" | "sizeBytes"
> & { mediaId: string };

export function toMobileRecordingMeta(take: Take, mediaId: string): MobileRecordingMeta {
  return {
    id: take.id,
    mediaId,
    createdAt: take.createdAt,
    durationMs: take.durationMs,
    mimeType: take.mimeType,
    sizeBytes: take.sizeBytes,
  };
}

export function getMobileRecordingStream(stream: MediaStream) {
  return stream;
}
