import { describe, expect, it } from "vitest";
import {
  describeEmbed,
  getLocalVideoId,
  makeLocalVideoLink,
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
});

