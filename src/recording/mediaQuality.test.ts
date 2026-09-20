import { describe, expect, it } from "vitest";
import {
  createHighQualityRecorderOptions,
  formatCameraCapture,
  getRecordingDimensions,
  getHighQualityCameraProfiles,
  HIGH_QUALITY_CAMERA_PROFILES,
} from "./mediaQuality";

describe("createHighQualityRecorderOptions", () => {
  it("keeps the high bitrate when the browser does not expose a preferred MIME type", () => {
    expect(createHighQualityRecorderOptions("")).toEqual({
      videoBitsPerSecond: 48_000_000,
      audioBitsPerSecond: 192_000,
    });
  });

  it("adds a supported MIME type without changing the quality settings", () => {
    expect(createHighQualityRecorderOptions("video/webm;codecs=vp9,opus")).toEqual({
      mimeType: "video/webm;codecs=vp9,opus",
      videoBitsPerSecond: 48_000_000,
      audioBitsPerSecond: 192_000,
    });
  });
});

describe("maximum quality recording output", () => {
  it("uses a 4K canvas for landscape recording", () => {
    expect(getRecordingDimensions("16:9")).toEqual({ width: 3840, height: 2160 });
  });

  it("keeps a 2160px short edge for portrait recording", () => {
    expect(getRecordingDimensions("3:4")).toEqual({ width: 2160, height: 2880 });
    expect(getRecordingDimensions("9:16")).toEqual({ width: 2160, height: 3840 });
  });
});

describe("high quality camera capture", () => {
  it("requests full HD at 30 fps before using compatibility fallbacks", () => {
    expect(HIGH_QUALITY_CAMERA_PROFILES[0]).toMatchObject({
      width: { ideal: 1920, min: 1280 },
      height: { ideal: 1080, min: 720 },
      frameRate: { ideal: 30, min: 24 },
    });
  });

  it("can request the rear camera without lowering the capture target", () => {
    expect(getHighQualityCameraProfiles("environment")[0]).toMatchObject({
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      facingMode: "environment",
    });
  });

  it("formats the actual device settings for the camera panel", () => {
    expect(formatCameraCapture({ width: 1920, height: 1080, frameRate: 29.97 })).toBe(
      "1920 × 1080 · 30 fps",
    );
  });
});
