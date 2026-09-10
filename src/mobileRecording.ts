import type { Take } from "./types";

export type MobileRecordingMeta = Pick<
  Take,
  "id" | "createdAt" | "durationMs" | "mimeType" | "sizeBytes"
> & { mediaId: string; chunked?: boolean; incomplete?: boolean };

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

/** Serialize disk writes. Successful chunks are released instead of retained for the whole take. */
export class MobileChunkWriter {
  private tail: Promise<void> = Promise.resolve();
  private failed = false;
  private nextIndex = 0;
  private queuedBytes = 0;
  readonly unsaved: Blob[] = [];

  constructor(
    private write: (blob: Blob, index: number) => Promise<unknown>,
    private onFailure: () => void,
  ) {}

  append(blob: Blob) {
    if (!blob.size) return;
    const index = this.nextIndex++;
    this.queuedBytes += blob.size;
    this.tail = this.tail.then(async () => {
      try {
        if (this.failed) this.unsaved.push(blob);
        else await this.write(blob, index);
      } catch {
        this.unsaved.push(blob);
        this.failed = true;
        this.onFailure();
      } finally {
        this.queuedBytes -= blob.size;
      }
    });
    // Stop acquisition if disk cannot keep up, before memory grows without bound.
    if (this.queuedBytes > 32 * 1024 * 1024) this.onFailure();
  }

  async finish() {
    await this.tail;
    return this.unsaved;
  }
}
