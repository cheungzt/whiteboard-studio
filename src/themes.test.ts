import { describe, expect, it } from "vitest";
import { applyThemeToElements, getExcalidrawUiTheme, getTheme } from "./themes";

describe("shape themes", () => {
  it("keeps images intact and transforms shapes", () => {
    const image = { id: "a", type: "image", version: 1 };
    const rectangle = { id: "b", type: "rectangle", version: 1 };
    const result = applyThemeToElements([image, rectangle], "marker");
    expect(result[0]).toBe(image);
    expect(result[1].strokeWidth).toBe(getTheme("marker").strokeWidth);
    expect(result[1].version).toBe(2);
  });

  it("keeps Excalidraw UI light for the custom chalk palette", () => {
    expect(getTheme("chalk").canvas).toBe("#171918");
    expect(getExcalidrawUiTheme("chalk")).toBe("light");
  });
});
