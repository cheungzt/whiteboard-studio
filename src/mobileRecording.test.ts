import { describe, expect, it } from "vitest";
import { getMobileRecordingStream, toMobileRecordingMeta } from "./mobileRecording";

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

  it("records the native camera stream without a frame-wide blur pipeline", () => {
    const cameraStream = {} as MediaStream;
    expect(getMobileRecordingStream(cameraStream)).toBe(cameraStream);
  });

});
