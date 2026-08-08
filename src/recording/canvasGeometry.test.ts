import { describe, expect, it } from "vitest";
import {
  getCameraPlacement,
  getCameraCornerPosition,
  getCenteredSquareCrop,
  getHorizontalMirrorTransform,
} from "./canvasGeometry";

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

describe("getCameraPlacement", () => {
  it("places the camera from normalized coordinates", () => {
    expect(getCameraPlacement(1000, 500, 0.2, { x: 50, y: 50 })).toEqual({
      diameter: 100,
      left: 450,
      top: 200,
      centerXPercent: 50,
      centerYPercent: 50,
    });
  });

  it("keeps the full camera circle inside the recorded frame", () => {
    expect(getCameraPlacement(1000, 500, 0.4, { x: 100, y: 100 })).toEqual({
      diameter: 200,
      left: 800,
      top: 300,
      centerXPercent: 90,
      centerYPercent: 80,
    });
  });
});

describe("getCameraCornerPosition", () => {
  it("keeps the original recording-safe inset from the right and bottom edges", () => {
    expect(getCameraCornerPosition(1600, 900, 0.2, "bottom-right")).toEqual({
      x: 89.875,
      y: 84.5,
    });
  });
});
