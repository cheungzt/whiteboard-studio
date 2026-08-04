import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MediaPopover } from "./MediaPopover";

describe("MediaPopover", () => {
  it("inserts a remote link and closes", () => {
    const onInsertEmbed = vi.fn();
    const onClose = vi.fn();
    render(
      <MediaPopover
        onClose={onClose}
        onInsertEmbed={onInsertEmbed}
        onUploadVideo={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("https://…"), {
      target: { value: "https://example.com/video" },
    });
    fireEvent.click(screen.getByRole("button", { name: "插入" }));

    expect(onInsertEmbed).toHaveBeenCalledWith("https://example.com/video");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("uploads a local video and closes", () => {
    const onUploadVideo = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <MediaPopover
        onClose={onClose}
        onInsertEmbed={vi.fn()}
        onUploadVideo={onUploadVideo}
      />,
    );
    const file = new File(["video"], "take-one.mp4", { type: "video/mp4" });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');

    expect(input).not.toBeNull();
    fireEvent.change(input!, { target: { files: [file] } });

    expect(onUploadVideo).toHaveBeenCalledWith(file);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
