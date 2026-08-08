import type { FontId } from "./types";

export type FontChoice = {
  id: FontId;
  name: string;
  language: "中文" | "English";
  family: string;
};

export const CJK_FONTS: FontChoice[] = [
  { id: "lxgw-wenkai", name: "霞鹜文楷", language: "中文", family: "'LXGW WenKai'" },
  { id: "lxgw-marker", name: "霞鹜漫黑", language: "中文", family: "'LXGW Marker Gothic'" },
  { id: "smiley", name: "得意黑", language: "中文", family: "'Smiley Sans'" },
  {
    id: "excalifont-cjk",
    name: "Excalifont",
    language: "中文",
    family: "'Excalifont', 'Xiaolai', 'Segoe UI Emoji'",
  },
];

export const LATIN_FONTS: FontChoice[] = [
  { id: "architects", name: "Architects Daughter", language: "English", family: "'Architects Daughter'" },
  { id: "excalifont", name: "Excalifont", language: "English", family: "'Excalifont'" },
  { id: "permanent-marker", name: "Permanent Marker", language: "English", family: "'Permanent Marker'" },
  { id: "oswald", name: "Oswald", language: "English", family: "'Oswald'" },
];

const ALL_FONTS = [...CJK_FONTS, ...LATIN_FONTS];

export const fontChoice = (id: FontId) =>
  ALL_FONTS.find((font) => font.id === id);

export const fontFamily = (id: FontId) =>
  fontChoice(id)?.family ?? "sans-serif";

export const compositeFamily = (cjk: FontId, latin: FontId) =>
  `${fontFamily(latin)}, ${fontFamily(cjk)}, sans-serif`;
