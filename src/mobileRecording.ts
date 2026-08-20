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

export function getBeautyFilter(smoothing: number, brightness: number) {
  const blur = Math.max(0, smoothing) * 0.45;
  const light = 1 + Math.max(0, brightness) / 100;
  return `blur(${blur.toFixed(2)}px) brightness(${light.toFixed(2)}) saturate(1.04)`;
}
