import { describe, expect, it } from "vitest";
import { getBeautyFilter, toMobileRecordingMeta } from "./mobileRecording";

describe("mobile recording memory model", () => {
  it("keeps video blobs out of the recording list metadata", () => {
    const blob = new Blob(["video"], { type: "video/webm" });
    const meta = toMobileRecordingMeta({
      id: "take-1",
      sceneId: "mobile",
      createdAt: 1,
      durationMs: 2_000,
      mimeType: blob.type,
      sizeBytes: blob.size,
      blob,
    }, "media-1");

    expect(meta).toEqual({
      id: "take-1",
      mediaId: "media-1",
      createdAt: 1,
      durationMs: 2_000,
      mimeType: "video/webm",
      sizeBytes: 5,
    });
    expect(meta).not.toHaveProperty("blob");
  });

  it("builds a bounded lightweight beauty filter", () => {
    expect(getBeautyFilter(2, 8)).toBe("blur(0.90px) brightness(1.08) saturate(1.04)");
  });
});
