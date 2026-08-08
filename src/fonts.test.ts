import { describe, expect, it } from "vitest";
import { compositeFamily, fontFamily } from "./fonts";

describe("Excalifont font chain", () => {
  it("uses Excalidraw's official Xiaolai Chinese companion", () => {
    const family = fontFamily("excalifont-cjk");

    expect(family).toContain("'Excalifont'");
    expect(family).toContain("'Xiaolai'");
    expect(family).not.toContain("LXGW WenKai");
  });

  it("keeps the same chain in the recording compositor", () => {
    expect(compositeFamily("excalifont-cjk", "excalifont"))
      .toContain("'Excalifont', 'Xiaolai', 'Segoe UI Emoji'");
  });
});
