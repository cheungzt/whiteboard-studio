export type SourceCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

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
