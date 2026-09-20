import type { AspectRatio } from "../types";

// Keep the short edge at 2160px for every canvas shape. This gives landscape,
// portrait and social portrait recordings the same 4K-class pixel density.
export const MAX_QUALITY_RECORDING_PRESETS: Record<AspectRatio, { width: number; height: number }> = {
  "16:9": { width: 3840, height: 2160 },
  "3:4": { width: 2160, height: 2880 },
  "9:16": { width: 2160, height: 3840 },
};

export const HIGH_QUALITY_VIDEO_BITS_PER_SECOND = 48_000_000;
export const HIGH_QUALITY_AUDIO_BITS_PER_SECOND = 192_000;
export const HIGH_QUALITY_FRAME_RATE = 30;

export type CameraFacingMode = "user" | "environment";

export function getHighQualityCameraProfiles(
  facingMode: CameraFacingMode = "user",
): MediaTrackConstraints[] {
  return [
    {
      width: { ideal: 1920, min: 1280 },
      height: { ideal: 1080, min: 720 },
      frameRate: { ideal: HIGH_QUALITY_FRAME_RATE, min: 24 },
      facingMode,
    },
    {
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: HIGH_QUALITY_FRAME_RATE },
      facingMode,
    },
    {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: HIGH_QUALITY_FRAME_RATE },
      facingMode,
    },
  ];
}

export const HIGH_QUALITY_CAMERA_PROFILES = getHighQualityCameraProfiles();

export function getSupportedRecordingMime() {
  const candidates = [
    "video/mp4;codecs=avc1.640033,mp4a.40.2",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? "";
}

export function getRecordingDimensions(aspectRatio: AspectRatio) {
  return MAX_QUALITY_RECORDING_PRESETS[aspectRatio];
}

export function createHighQualityRecorderOptions(mimeType: string): MediaRecorderOptions {
  return {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: HIGH_QUALITY_VIDEO_BITS_PER_SECOND,
    audioBitsPerSecond: HIGH_QUALITY_AUDIO_BITS_PER_SECOND,
  };
}

export function formatCameraCapture(settings?: MediaTrackSettings) {
  if (!settings?.width || !settings.height) return "等待摄像头画面";
  const frameRate = settings.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : "";
  return `${settings.width} × ${settings.height}${frameRate}`;
}
