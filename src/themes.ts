import type { ShapeThemeId } from "./types";

export type ShapeTheme = {
  id: ShapeThemeId;
  name: string;
  description: string;
  canvas: string;
  ink: string;
  roughness: number;
  strokeWidth: number;
  fillStyle: "hachure" | "cross-hatch" | "solid";
  radius: number;
};

export const SHAPE_THEMES: ShapeTheme[] = [
  {
    id: "blueprint",
    name: "工程草图",
    description: "细线、克制、适合拆结构",
    canvas: "#f7f7f5",
    ink: "#161616",
    roughness: 1,
    strokeWidth: 1,
    fillStyle: "hachure",
    radius: 2,
  },
  {
    id: "marker",
    name: "粗笔马克",
    description: "重笔触、高对比、适合观点",
    canvas: "#fbfaf6",
    ink: "#080808",
    roughness: 2,
    strokeWidth: 3,
    fillStyle: "solid",
    radius: 10,
  },
  {
    id: "business",
    name: "商业白板",
    description: "干净规整、适合方案汇报",
    canvas: "#ffffff",
    ink: "#202020",
    roughness: 0,
    strokeWidth: 2,
    fillStyle: "solid",
    radius: 8,
  },
  {
    id: "chalk",
    name: "黑板粉笔",
    description: "深色底、粉笔式黑白反转",
    canvas: "#171918",
    ink: "#f2f0e8",
    roughness: 2,
    strokeWidth: 2,
    fillStyle: "cross-hatch",
    radius: 4,
  },
];

export const getTheme = (id: ShapeThemeId) =>
  SHAPE_THEMES.find((theme) => theme.id === id) ?? SHAPE_THEMES[2];

// TAKE ONE themes already write their final canvas and ink colors. Excalidraw's
// dark UI theme adds an invert filter to the canvas, which would reverse them a
// second time and make the live blackboard look gray while recording stays dark.
export const getExcalidrawUiTheme = (_id: ShapeThemeId): "light" => "light";

export function applyThemeToElements(elements: readonly any[], id: ShapeThemeId) {
  const theme = getTheme(id);
  return elements.map((element) => {
    if (element.isDeleted || element.type === "image") return element;
    return {
      ...element,
      strokeColor: theme.ink,
      backgroundColor: "transparent",
      roughness: theme.roughness,
      strokeWidth: theme.strokeWidth,
      fillStyle: theme.fillStyle,
      version: (element.version ?? 0) + 1,
      versionNonce: Math.floor(Math.random() * 2_147_483_647),
      updated: Date.now(),
    };
  });
}
