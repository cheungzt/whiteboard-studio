export type SourceCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type HorizontalMirrorTransform = {
  translateX: number;
  scaleX: 1 | -1;
};

export type CameraPosition = {
  x: number;
  y: number;
};

export type CameraPlacement = {
  diameter: number;
  left: number;
  top: number;
  centerXPercent: number;
  centerYPercent: number;
};

export type CameraCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export function getHorizontalMirrorTransform(
  width: number,
  mirrored: boolean,
): HorizontalMirrorTransform {
  return mirrored
    ? { translateX: width, scaleX: -1 }
    : { translateX: 0, scaleX: 1 };
}

export function getCameraPlacement(
  canvasWidth: number,
  canvasHeight: number,
  scale: number,
  position: CameraPosition,
): CameraPlacement {
  const diameter = Math.max(0, Math.min(canvasWidth, canvasHeight) * scale);
  const desiredLeft = canvasWidth * position.x / 100 - diameter / 2;
  const desiredTop = canvasHeight * position.y / 100 - diameter / 2;
  const left = Math.min(Math.max(0, desiredLeft), Math.max(0, canvasWidth - diameter));
  const top = Math.min(Math.max(0, desiredTop), Math.max(0, canvasHeight - diameter));
  return {
    diameter,
    left,
    top,
    centerXPercent: canvasWidth > 0 ? (left + diameter / 2) / canvasWidth * 100 : 50,
    centerYPercent: canvasHeight > 0 ? (top + diameter / 2) / canvasHeight * 100 : 50,
  };
}

export function getCameraCornerPosition(
  canvasWidth: number,
  canvasHeight: number,
  scale: number,
  corner: CameraCorner,
): CameraPosition {
  const diameter = Math.max(0, Math.min(canvasWidth, canvasHeight) * scale);
  const insetX = canvasWidth * 0.045;
  const insetY = canvasHeight * 0.055;
  const left = corner.endsWith("left") ? insetX : canvasWidth - diameter - insetX;
  const top = corner.startsWith("top") ? insetY : canvasHeight - diameter - insetY;
  return {
    x: canvasWidth > 0 ? (left + diameter / 2) / canvasWidth * 100 : 50,
    y: canvasHeight > 0 ? (top + diameter / 2) / canvasHeight * 100 : 50,
  };
}

export function getCenteredSquareCrop(
  sourceWidth: number,
  sourceHeight: number,
): SourceCrop | null {
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;
  const size = Math.min(sourceWidth, sourceHeight);
  return {
    x: (sourceWidth - size) / 2,
    y: (sourceHeight - size) / 2,
    width: size,
    height: size,
  };
}
