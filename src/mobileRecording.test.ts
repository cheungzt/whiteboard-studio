import { describe, expect, it, vi } from "vitest";
import { MobileChunkWriter, getMobileRecordingStream, toMobileRecordingMeta } from "./mobileRecording";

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

describe("incremental mobile recording storage", () => {
  it("writes five minutes of chunks in order without retaining saved blobs", async () => {
    const write = vi.fn(async () => undefined);
    const failure = vi.fn();
    const writer = new MobileChunkWriter(write, failure);
    for (let i = 0; i < 300; i++) writer.append(new Blob([String(i)]));
    expect(await writer.finish()).toEqual([]);
    expect(write).toHaveBeenCalledTimes(300);
    expect(write.mock.calls.map((call) => (call as unknown[])[1])).toEqual(Array.from({ length: 300 }, (_, i) => i));
    expect(failure).not.toHaveBeenCalled();
  });

  it("retains failed and final chunks in order for export when quota is exhausted", async () => {
    const blobs = [new Blob(["first"]), new Blob(["second"]), new Blob(["final"])];
    const write = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("QuotaExceededError"));
    const failure = vi.fn();
    const writer = new MobileChunkWriter(write, failure);
    blobs.forEach((blob) => writer.append(blob));
    expect(await writer.finish()).toEqual(blobs.slice(1));
    expect(failure).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(2);
  });
});
