import { useCallback, useEffect, useRef, useState } from "react";
import type { AspectRatio, RecordingStatus, Take } from "../types";
import {
  getCameraPlacement,
  getCenteredSquareCrop,
  getHorizontalMirrorTransform,
  type CameraPosition,
} from "./canvasGeometry";
import { transition } from "./stateMachine";
import { wrapTextLines } from "./textLayout";
import {
  createHighQualityRecorderOptions,
  getRecordingDimensions,
  getSupportedRecordingMime,
  HIGH_QUALITY_CAMERA_PROFILES,
  HIGH_QUALITY_FRAME_RATE,
} from "./mediaQuality";

function drawMultilineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
) {
  const lines = wrapTextLines(text, maxWidth, (value) => ctx.measureText(value).width);
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * fontSize * lineHeight);
  });
  return lines.length ? fontSize + (lines.length - 1) * fontSize * lineHeight : 0;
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
  titleLineHeight: number;
  bodyLineHeight: number;
  titleFontSize: number;
  bodyFontSize: number;
  titlePositionX: number;
  titlePositionY: number;
  bodyPositionX: number;
  bodyPositionY: number;
  cameraScale: number;
  cameraBorderWidth: number;
  cameraMirrored: boolean;
  cameraPosition: CameraPosition;
  sharedScreenStream?: MediaStream | null;
  captureWhiteboard?: () => void;
};

export function useRecorder(options: RecorderOptions) {
  const [status, setStatus] = useState<RecordingStatus>("idle");
  const [error, setError] = useState("");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [encodingVideoBitsPerSecond, setEncodingVideoBitsPerSecond] = useState(0);
  const statusRef = useRef<RecordingStatus>("idle");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const pausedAtRef = useRef(0);
  const pausedTotalRef = useRef(0);
  const resolveRef = useRef<((take: Take) => void) | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const move = useCallback((event: Parameters<typeof transition>[1]) => {
    const next = transition(statusRef.current, event);
    statusRef.current = next;
    setStatus(next);
  }, []);

  const requestDevices = useCallback(async () => {
    try {
      move("REQUEST");
      setError("");
      let stream: MediaStream | null = null;
      let lastError: unknown;
      for (const video of HIGH_QUALITY_CAMERA_PROFILES) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video,
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          break;
        } catch (cause) {
          lastError = cause;
          if (cause instanceof DOMException && cause.name === "NotAllowedError") throw cause;
        }
      }
      if (!stream) throw lastError;
      const cameraTrack = stream.getVideoTracks()[0];
      if (cameraTrack && "contentHint" in cameraTrack) cameraTrack.contentHint = "detail";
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
    const preset = getRecordingDimensions(options.aspectRatio);
    if (canvas.width !== preset.width || canvas.height !== preset.height) {
      canvas.width = preset.width;
      canvas.height = preset.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const board = options.whiteboardCanvas.current;
    if (board?.width) {
      ctx.drawImage(board, 0, 0, canvas.width, canvas.height);
    }

    const titleSize = Math.round(canvas.width * options.titleFontSize / 100);
    const bodySize = Math.round(canvas.width * options.bodyFontSize / 100);
    ctx.fillStyle = options.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const titleX = canvas.width * options.titlePositionX / 100;
    const titleY = canvas.height * options.titlePositionY / 100;
    const textWidth = canvas.width * 0.72;
    ctx.font = `700 ${titleSize}px ${options.headlineFont}`;
    if (options.headline) {
      drawMultilineText(
        ctx,
        options.headline,
        titleX,
        titleY,
        textWidth,
        titleSize,
        options.titleLineHeight,
      );
    }
    const bodyX = canvas.width * options.bodyPositionX / 100;
    const bodyY = canvas.height * options.bodyPositionY / 100;
    ctx.font = `400 ${bodySize}px ${options.bodyFont}`;
    if (options.body) {
      drawMultilineText(
        ctx,
        options.body,
        bodyX,
        bodyY,
        textWidth,
        bodySize,
        options.bodyLineHeight,
      );
    }

    const video = options.cameraVideo.current;
    if (mediaStream) {
      const placement = getCameraPlacement(
        canvas.width,
        canvas.height,
        options.cameraScale,
        options.cameraPosition,
      );
      const diameter = Math.round(placement.diameter);
      const x = Math.round(placement.left);
      const y = Math.round(placement.top);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + diameter / 2, y + diameter / 2, diameter / 2, 0, Math.PI * 2);
      ctx.clip();
      const crop = video && video.readyState >= 2
        ? getCenteredSquareCrop(video.videoWidth, video.videoHeight)
        : null;
      if (video && crop) {
        const mirror = getHorizontalMirrorTransform(diameter, options.cameraMirrored);
        ctx.translate(x + mirror.translateX, y);
        ctx.scale(mirror.scaleX, 1);
        ctx.drawImage(
          video,
          crop.x,
          crop.y,
          crop.width,
          crop.height,
          0,
          0,
          diameter,
          diameter,
        );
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

  useEffect(() => {
    if (!document.fonts) return;
    let cancelled = false;
    const titleSample = options.headline || "标题 Title";
    const bodySample = options.body || "正文 Body";

    void Promise.allSettled([
      document.fonts.load(`700 86px ${options.headlineFont}`, titleSample),
      document.fonts.load(`400 42px ${options.bodyFont}`, bodySample),
    ]).then(() => {
      if (!cancelled) drawFrame();
    });

    return () => {
      cancelled = true;
    };
  }, [
    drawFrame,
    options.body,
    options.bodyFont,
    options.headline,
    options.headlineFont,
  ]);

  const startRenderLoop = useCallback(() => {
    const frameInterval = 1000 / HIGH_QUALITY_FRAME_RATE;
    let previousFrameAt = 0;
    const render = (now: number) => {
      if (now - previousFrameAt >= frameInterval) {
        drawFrame();
        previousFrameAt = now;
      }
      rafRef.current = requestAnimationFrame(render);
    };
    rafRef.current = requestAnimationFrame(render);
  }, [drawFrame]);

  useEffect(() => {
    if (!mediaStream || (status !== "preview" && status !== "completed")) return;
    const frameInterval = 1000 / HIGH_QUALITY_FRAME_RATE;
    let previewFrame = 0;
    let previousFrameAt = 0;
    const renderPreview = (now: number) => {
      if (now - previousFrameAt >= frameInterval) {
        drawFrame();
        previousFrameAt = now;
      }
      previewFrame = requestAnimationFrame(renderPreview);
    };
    previewFrame = requestAnimationFrame(renderPreview);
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
    const canvasStream = options.outputCanvas.current.captureStream(HIGH_QUALITY_FRAME_RATE);
    const canvasVideoTrack = canvasStream.getVideoTracks()[0];
    if (canvasVideoTrack && "contentHint" in canvasVideoTrack) canvasVideoTrack.contentHint = "detail";
    const audioTracks = [
      ...mediaStream.getAudioTracks(),
      ...(options.sharedScreenStream?.getAudioTracks() ?? []),
    ];
    let recordingAudioTracks = audioTracks;
    if (audioTracks.length > 1) {
      const audioContext = new AudioContext();
      const destination = audioContext.createMediaStreamDestination();
      audioTracks.forEach((track) => {
        const source = audioContext.createMediaStreamSource(new MediaStream([track]));
        source.connect(destination);
      });
      await audioContext.resume();
      audioContextRef.current = audioContext;
      recordingAudioTracks = destination.stream.getAudioTracks();
    }
    const combined = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...recordingAudioTracks,
    ]);
    const mimeType = getSupportedRecordingMime();
    const recorder = new MediaRecorder(combined, createHighQualityRecorderOptions(mimeType));
    setEncodingVideoBitsPerSecond(recorder.videoBitsPerSecond || 0);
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
      void audioContextRef.current?.close();
      audioContextRef.current = null;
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
    encodingVideoBitsPerSecond,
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
