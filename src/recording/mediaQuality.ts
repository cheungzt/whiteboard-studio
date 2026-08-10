export const HIGH_QUALITY_VIDEO_BITS_PER_SECOND = 24_000_000;
export const HIGH_QUALITY_AUDIO_BITS_PER_SECOND = 192_000;
export const HIGH_QUALITY_FRAME_RATE = 30;

export const HIGH_QUALITY_CAMERA_PROFILES: MediaTrackConstraints[] = [
  {
    width: { ideal: 1920, min: 1280 },
    height: { ideal: 1080, min: 720 },
    frameRate: { ideal: HIGH_QUALITY_FRAME_RATE, min: 24 },
    facingMode: "user",
  },
  {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    frameRate: { ideal: HIGH_QUALITY_FRAME_RATE },
    facingMode: "user",
  },
  {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: HIGH_QUALITY_FRAME_RATE },
    facingMode: "user",
  },
];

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
