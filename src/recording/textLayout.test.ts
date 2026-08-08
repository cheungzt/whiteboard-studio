import { describe, expect, it } from "vitest";
import { wrapTextLines } from "./textLayout";

const measureCharacters = (text: string) => Array.from(text).length;

describe("wrapTextLines", () => {
  it("wraps a large Chinese title instead of horizontally squeezing it", () => {
    const lines = wrapTextLines("把复杂的事，讲清楚。", 5, measureCharacters);

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => measureCharacters(line) <= 5)).toBe(true);
    expect(lines.join("")).toBe("把复杂的事，讲清楚。");
  });

  it("keeps English words intact when they fit on the next line", () => {
    expect(wrapTextLines("Draw your thinking", 10, measureCharacters)).toEqual([
      "Draw your",
      "thinking",
    ]);
  });

  it("preserves intentional line breaks", () => {
    expect(wrapTextLines("第一行\n第二行", 20, measureCharacters)).toEqual([
      "第一行",
      "第二行",
    ]);
  });
});
