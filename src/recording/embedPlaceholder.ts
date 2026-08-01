export type RectLike = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export type CanvasRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function clipRectToCanvas(
  element: RectLike,
  guide: RectLike,
  canvasWidth: number,
  canvasHeight: number,
): CanvasRect | null {
  const left = Math.max(element.left, guide.left);
  const top = Math.max(element.top, guide.top);
  const right = Math.min(element.right, guide.right);
  const bottom = Math.min(element.bottom, guide.bottom);
  if (right <= left || bottom <= top || guide.width <= 0 || guide.height <= 0) return null;

  return {
    x: (left - guide.left) / guide.width * canvasWidth,
    y: (top - guide.top) / guide.height * canvasHeight,
    width: (right - left) / guide.width * canvasWidth,
    height: (bottom - top) / guide.height * canvasHeight,
  };
}
