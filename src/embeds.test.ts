import { describe, expect, it } from "vitest";
import {
  describeEmbed,
  getLocalVideoId,
  makeLocalVideoLink,
  needsWebCapture,
  shouldRequestWebCapture,
  validateEmbedLink,
} from "./embeds";

describe("embed links", () => {
  it("keeps local video ids stable across scene persistence", () => {
    const link = makeLocalVideoLink("video-123");
    expect(link).toBe("whiteboard-video://video-123");
    expect(getLocalVideoId(link)).toBe("video-123");
    expect(describeEmbed(link)?.kind).toBe("local-video");
  });

  it("normalizes supported video pages to privacy-friendly players", () => {
    expect(describeEmbed("https://youtu.be/dQw4w9WgXcQ")?.source)
      .toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(describeEmbed("https://www.bilibili.com/video/BV1xx411c7mD")?.source)
      .toContain("player.bilibili.com/player.html?bvid=BV1xx411c7mD");
  });

  it("allows http pages but rejects unsafe and malformed schemes", () => {
    expect(validateEmbedLink("https://example.com/demo")).toBe(true);
    expect(validateEmbedLink("javascript:alert(1)")).toBe(false);
    expect(validateEmbedLink("not a url")).toBe(false);
  });

  it("requests tab capture only when the scene contains a remote embed", () => {
    const remote = [{ type: "embeddable", link: "https://youtu.be/dQw4w9WgXcQ" }];
    const local = [{ type: "embeddable", link: makeLocalVideoLink("video-123") }];
    const image = [{ type: "image", link: "https://example.com/image.png" }];

    expect(needsWebCapture(remote, false)).toBe(true);
    expect(needsWebCapture(remote, true)).toBe(false);
    expect(needsWebCapture(local, false)).toBe(false);
    expect(needsWebCapture(image, false)).toBe(false);
  });

  it("requests tab capture when recording, never when only previewing the range", () => {
    const remote = [{ type: "embeddable", link: "https://youtu.be/dQw4w9WgXcQ" }];

    expect(shouldRequestWebCapture("preview", remote, false)).toBe(false);
    expect(shouldRequestWebCapture("record", remote, false)).toBe(true);
    expect(shouldRequestWebCapture("record", remote, true)).toBe(false);
  });
});
