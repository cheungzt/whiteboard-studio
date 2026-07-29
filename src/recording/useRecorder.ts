import { useCallback, useEffect, useRef, useState } from "react";
import type { AspectRatio, RecordingStatus, Take } from "../types";
import { transition } from "./stateMachine";

const PRESETS: Record<AspectRatio, { width: number; height: number }> = {
  "16:9": { width: 1920, height: 1080 },
  "3:4": { width: 1080, height: 1440 },
  "9:16": { width: 1080, height: 1920 },
};

function supportedMime() {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? "";
}

type RecorderOptions = {
  sceneId: string;
  aspectRatio: AspectRatio;
  whiteboardCanvas: React.RefObject<HTMLCanvasElement | null>;
  cameraVideo: React.RefObject<HTMLVideoElement | null>;
  outputCanvas: React.RefObject<HTMLCanvasElement | null>;
  background: string;
  ink: string;
  headline: string;
  body: string;
  headlineFont: string;
  bodyFont: string;
  cameraScale: number;
  cameraBorderWidth: number;
  captureWhiteboard?: () => void;
};

export function useRecorder(options: RecorderOptions) {
  const [status, setStatus] = useState<RecordingStatus>("idle");
  const [error, setError] = useState("");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const statusRef = useRef<RecordingStatus>("idle");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const pausedAtRef = useRef(0);
  const pausedTotalRef = useRef(0);
  const resolveRef = useRef<((take: Take) => void) | null>(null);

  const move = useCallback((event: Parameters<typeof transition>[1]) => {
    const next = transition(statusRef.current, event);
    statusRef.current = next;
    setStatus(next);
  }, []);

  const requestDevices = useCallback(async () => {
    try {
      move("REQUEST");
      setError("");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      setMediaStream(stream);
      if (options.cameraVideo.current) {
        options.cameraVideo.current.srcObject = stream;
        void options.cameraVideo.current.play().catch(() => {
          // The stream is still usable by the compositor; Chrome may defer the
          // visible preview until the next user gesture.
        });
      }
      move("PERMISSION_GRANTED");
    } catch (cause) {
      setError(
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "摄像头或麦克风未授权。请在 Chrome 地址栏左侧允许权限后重试。"
          : "没有找到可用的摄像头或麦克风，请检查设备连接。",
      );
      move("FAIL");
    }
  }, [move, options.cameraVideo]);

  const drawFrame = useCallback(() => {
    options.captureWhiteboard?.();
    const canvas = options.outputCanvas.current;
    if (!canvas) return;
    const preset = PRESETS[options.aspectRatio];
    if (canvas.width !== preset.width || canvas.height !== preset.height) {
      canvas.width = preset.width;
      canvas.height = preset.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const board = options.whiteboardCanvas.current;
    if (board?.width) {
      ctx.drawImage(board, 0, 0, canvas.width, canvas.height);
    }

    const titleSize = Math.round(canvas.width * 0.045);
    const bodySize = Math.round(canvas.width * 0.022);
    ctx.fillStyle = options.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `700 ${titleSize}px ${options.headlineFont}`;
    if (options.headline) ctx.fillText(options.headline, canvas.width * 0.06, canvas.height * 0.15, canvas.width * 0.72);
    ctx.font = `400 ${bodySize}px ${options.bodyFont}`;
    if (options.body) ctx.fillText(options.body, canvas.width * 0.06, canvas.height * 0.22, canvas.width * 0.72);

    const video = options.cameraVideo.current;
    if (mediaStream) {
      const diameter = Math.round(Math.min(canvas.width, canvas.height) * options.cameraScale);
      const x = canvas.width - diameter - canvas.width * 0.045;
      const y = canvas.height - diameter - canvas.height * 0.055;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + diameter / 2, y + diameter / 2, diameter / 2, 0, Math.PI * 2);
      ctx.clip();
      if (video && video.readyState >= 2) {
        ctx.translate(x + diameter, y);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, diameter, diameter);
      } else {
        ctx.fillStyle = "#242522";
        ctx.fillRect(x, y, diameter, diameter);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `700 ${Math.round(diameter * 0.15)}px sans-serif`;
        ctx.fillText("CAM", x + diameter / 2, y + diameter / 2);
      }
      ctx.restore();
      ctx.strokeStyle = options.background === "#171918" ? "#ffffff" : "#111111";
      if (options.cameraBorderWidth > 0) {
        ctx.lineWidth = options.cameraBorderWidth;
        ctx.beginPath();
        ctx.arc(x + diameter / 2, y + diameter / 2, diameter / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, [mediaStream, options]);

  useEffect(() => {
    drawFrame();
  }, [drawFrame]);

  const startRenderLoop = useCallback(() => {
    const render = () => {
      drawFrame();
      rafRef.current = requestAnimationFrame(render);
    };
    render();
  }, [drawFrame]);

  useEffect(() => {
    if (!mediaStream || (status !== "preview" && status !== "completed")) return;
    let previewFrame = 0;
    const renderPreview = () => {
      drawFrame();
      previewFrame = requestAnimationFrame(renderPreview);
    };
    renderPreview();
    return () => cancelAnimationFrame(previewFrame);
  }, [drawFrame, mediaStream, status]);

  const beginRecording = useCallback(async () => {
    if (
      !mediaStream ||
      !options.outputCanvas.current ||
      (statusRef.current !== "preview" && statusRef.current !== "completed")
    ) return;
    move("COUNTDOWN");
    for (let value = 3; value > 0; value -= 1) {
      setCountdown(value);
      await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
    setCountdown(0);
    drawFrame();
    const canvasStream = options.outputCanvas.current.captureStream(30);
    const combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...mediaStream.getAudioTracks(),
    ]);
    const mimeType = supportedMime();
    const recorder = new MediaRecorder(combined, mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : undefined);
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      setError("录制被浏览器中断，现有片段会尽量保留。");
      setStatus("error");
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
      const take: Take = {
        id: crypto.randomUUID(),
        sceneId: options.sceneId,
        createdAt: Date.now(),
        durationMs: elapsedMs || Date.now() - startedAtRef.current - pausedTotalRef.current,
        mimeType: blob.type,
        sizeBytes: blob.size,
        blob,
      };
      resolveRef.current?.(take);
      resolveRef.current = null;
    };
    startedAtRef.current = Date.now();
    pausedTotalRef.current = 0;
    setElapsedMs(0);
    recorder.start(1000);
    startRenderLoop();
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current - pausedTotalRef.current);
    }, 200);
    move("START");
  }, [drawFrame, elapsedMs, mediaStream, move, options, startRenderLoop]);

  const pause = useCallback(() => {
    recorderRef.current?.pause();
    pausedAtRef.current = Date.now();
    window.clearInterval(timerRef.current);
    move("PAUSE");
  }, [move]);

  const resume = useCallback(() => {
    recorderRef.current?.resume();
    pausedTotalRef.current += Date.now() - pausedAtRef.current;
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current - pausedTotalRef.current);
    }, 200);
    move("RESUME");
  }, [move]);

  const stop = useCallback(
    () =>
      new Promise<Take>((resolve) => {
        resolveRef.current = resolve;
        cancelAnimationFrame(rafRef.current);
        window.clearInterval(timerRef.current);
        move("STOP");
        recorderRef.current?.stop();
      }),
    [move],
  );

  const markSaved = useCallback(() => move("SAVED"), [move]);
  const reset = useCallback(() => move("RESET"), [move]);

  useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current);
      window.clearInterval(timerRef.current);
      mediaStream?.getTracks().forEach((track) => track.stop());
    },
    [mediaStream],
  );

  return {
    status,
    error,
    elapsedMs,
    countdown,
    mediaStream,
    requestDevices,
    beginRecording,
    pause,
    resume,
    stop,
    markSaved,
    reset,
    drawFrame,
  };
}
