import { describe, expect, it } from "vitest";
import { getCenteredSquareCrop, getHorizontalMirrorTransform } from "./canvasGeometry";

describe("getCenteredSquareCrop", () => {
  it("center-crops a landscape camera frame without squeezing it", () => {
    expect(getCenteredSquareCrop(1280, 720)).toEqual({
      x: 280,
      y: 0,
      width: 720,
      height: 720,
    });
  });

  it("center-crops a portrait camera frame without squeezing it", () => {
    expect(getCenteredSquareCrop(720, 1280)).toEqual({
      x: 0,
      y: 280,
      width: 720,
      height: 720,
    });
  });

  it("rejects camera frames before their intrinsic size is available", () => {
    expect(getCenteredSquareCrop(0, 0)).toBeNull();
  });
});

describe("getHorizontalMirrorTransform", () => {
  it("mirrors the camera across the destination width", () => {
    expect(getHorizontalMirrorTransform(240, true)).toEqual({
      translateX: 240,
      scaleX: -1,
    });
  });

  it("keeps the camera direction unchanged when mirroring is off", () => {
    expect(getHorizontalMirrorTransform(240, false)).toEqual({
      translateX: 0,
      scaleX: 1,
    });
  });
});
