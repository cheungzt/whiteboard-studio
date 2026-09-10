import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MobileApp from "./MobileApp";

const storage = vi.hoisted(() => ({
  beginMobileRecording: vi.fn(), appendMobileChunk: vi.fn(), finishMobileRecording: vi.fn(),
  loadMobileRecordings: vi.fn(), loadMobileRecordingBlob: vi.fn(),
  migrateLegacyMobileRecordings: vi.fn(), deleteMobileRecording: vi.fn(),
}));
vi.mock("./db", () => storage);

class Recorder {
  static instances: Recorder[] = [];
  static isTypeSupported() { return true; }
  state = "inactive";
  mimeType = "video/mp4";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  onerror?: () => void;
  constructor(readonly stream: MediaStream) { Recorder.instances.push(this); }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["final"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  Recorder.instances = [];
  storage.loadMobileRecordings.mockResolvedValue([]);
  storage.migrateLegacyMobileRecordings.mockResolvedValue(undefined);
  storage.beginMobileRecording.mockResolvedValue(undefined);
  storage.appendMobileChunk.mockResolvedValue(undefined);
  storage.finishMobileRecording.mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.stubGlobal("MediaRecorder", Recorder);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("mobile camera and prompter", () => {
  it("uses the chosen font while editing and reading and allows undoing clear", async () => {
    const { container } = render(<MobileApp />);
    const input = screen.getByPlaceholderText("把要说的话写在这里…");
    fireEvent.change(input, { target: { value: "测试提词文字" } });
    fireEvent.click(screen.getByText("设置"));
    fireEvent.change(screen.getByLabelText(/字号/), { target: { value: "42" } });
    expect(input).toHaveStyle({ fontSize: "42px" });
    fireEvent.click(screen.getByText("完成"));
    expect(container.querySelector(".mobile-prompt-copy")).toHaveStyle({ fontSize: "42px" });
    fireEvent.click(screen.getByText("清空文字"));
    expect(screen.queryByText("测试提词文字")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("撤销清空"));
    expect(screen.getByText("测试提词文字")).toBeInTheDocument();
    expect(localStorage.getItem("take-one-mobile-font-size")).toBe("42");
  });

  it("flushes the final chunk, closes the old camera and records again with a fresh stream", async () => {
    const streams = Array.from({ length: 2 }, () => {
      const track = { readyState: "live", stop: vi.fn(), getSettings: () => ({ width: 1920, height: 1080 }) };
      return { getVideoTracks: () => [track], getTracks: () => [track] };
    });
    const getUserMedia = vi.fn().mockResolvedValueOnce(streams[0]).mockResolvedValueOnce(streams[1]);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    const { container } = render(<MobileApp />);
    fireEvent.click(screen.getByLabelText("测试摄像头"));
    await screen.findByLabelText("开始录制");
    fireEvent.click(screen.getByLabelText("开始录制"));
    await screen.findByLabelText("停止录制");
    expect(container.querySelector(".mobile-prompt-copy")).toHaveStyle({ fontSize: "30px" });
    fireEvent.click(screen.getByLabelText("停止录制"));
    await waitFor(() => expect(storage.finishMobileRecording).toHaveBeenCalledTimes(1));
    expect(storage.appendMobileChunk).toHaveBeenCalledTimes(1);
    expect(streams[0].getTracks()[0].stop).toHaveBeenCalled();
    expect(container.querySelector(".mobile-recordings-sheet video")).toBeNull();
    fireEvent.click(await screen.findByText("继续拍摄"));
    await screen.findByLabelText("开始录制");
    fireEvent.click(screen.getByLabelText("开始录制"));
    await screen.findByLabelText("停止录制");
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(Recorder.instances[1].stream).toBe(streams[1]);
    fireEvent.click(screen.getByLabelText("停止录制"));
    await waitFor(() => expect(storage.finishMobileRecording).toHaveBeenCalledTimes(2));
  });

  it("keeps an export recovery action when a chunk cannot be saved", async () => {
    storage.appendMobileChunk.mockRejectedValue(new Error("QuotaExceededError"));
    const track = { readyState: "live", stop: vi.fn(), getSettings: () => ({}) };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
      getUserMedia: vi.fn().mockResolvedValue({ getVideoTracks: () => [track], getTracks: () => [track] }),
    } });
    render(<MobileApp />);
    fireEvent.click(screen.getByLabelText("测试摄像头"));
    fireEvent.click(await screen.findByLabelText("开始录制"));
    fireEvent.click(await screen.findByLabelText("停止录制"));
    expect(await screen.findByText("导出本次录像（未完全保存）")).toBeInTheDocument();
    expect(storage.finishMobileRecording).not.toHaveBeenCalled();
  });
});
