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

export function getHorizontalMirrorTransform(
  width: number,
  mirrored: boolean,
): HorizontalMirrorTransform {
  return mirrored
    ? { translateX: width, scaleX: -1 }
    : { translateX: 0, scaleX: 1 };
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
