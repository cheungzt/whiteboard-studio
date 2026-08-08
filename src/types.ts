export type AspectRatio = "16:9" | "3:4" | "9:16";
export type ShapeThemeId = "blueprint" | "marker" | "business" | "chalk";
export type FontId =
  | "lxgw-wenkai"
  | "lxgw-marker"
  | "smiley"
  | "architects"
  | "excalifont"
  | "excalifont-cjk"
  | "permanent-marker"
  | "oswald";

export type CanvasSnapshot = {
  elements: readonly unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
};

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
};

export type Scene = {
  id: string;
  projectId: string;
  title: string;
  script: string;
  headline: string;
  body: string;
  theme: ShapeThemeId;
  titleCjk: FontId;
  titleLatin: FontId;
  bodyCjk: FontId;
  bodyLatin: FontId;
  titleLineHeight: number;
  bodyLineHeight: number;
  textBlockGap: number;
  titleFontSize: number;
  bodyFontSize: number;
  titlePositionX: number;
  titlePositionY: number;
  bodyPositionX: number;
  bodyPositionY: number;
  snapshot?: CanvasSnapshot;
};

export type Take = {
  id: string;
  sceneId: string;
  createdAt: number;
  durationMs: number;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
};

export type RecordingStatus =
  | "idle"
  | "requesting_permissions"
  | "preview"
  | "countdown"
  | "recording"
  | "paused"
  | "finalizing"
  | "completed"
  | "error";
