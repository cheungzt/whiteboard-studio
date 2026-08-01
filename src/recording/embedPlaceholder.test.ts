import { describe, expect, it } from "vitest";
import { clipRectToCanvas } from "./embedPlaceholder";

const guide = { left: 100, top: 50, right: 900, bottom: 500, width: 800, height: 450 };

describe("embed placeholder geometry", () => {
  it("preserves an embed's position and size inside the recording range", () => {
    expect(clipRectToCanvas(
      { left: 300, top: 140, right: 700, bottom: 365, width: 400, height: 225 },
      guide,
      1920,
      1080,
    )).toEqual({ x: 480, y: 216, width: 960, height: 540 });
  });

  it("clips embeds at the recording boundary and ignores outside embeds", () => {
    expect(clipRectToCanvas(
      { left: 20, top: 0, right: 300, bottom: 140, width: 280, height: 140 },
      guide,
      1920,
      1080,
    )).toEqual({ x: 0, y: 0, width: 480, height: 216 });
    expect(clipRectToCanvas(
      { left: 920, top: 100, right: 1100, bottom: 300, width: 180, height: 200 },
      guide,
      1920,
      1080,
    )).toBeNull();
  });
});
