import { useCallback, useEffect, useRef, useState } from "react";
import {
  createHighQualityRecorderOptions,
  formatCameraCapture,
  getHighQualityCameraProfiles,
  getSupportedRecordingMime,
  type CameraFacingMode,
} from "./recording/mediaQuality";

type MobileRecordingStatus = "idle" | "preview" | "recording" | "complete";

const SCRIPT_KEY = "take-one-mobile-script";

function formatTime(ms: number) {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function fileExtension(mimeType: string) {
  return mimeType.includes("mp4") ? "mp4" : "webm";
}

export default function MobileApp() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<MobileRecordingStatus>("idle");
  const [facingMode, setFacingMode] = useState<CameraFacingMode>("user");
  const [mirrored, setMirrored] = useState(true);
  const [script, setScript] = useState(() => localStorage.getItem(SCRIPT_KEY) ?? "");
  const [editingScript, setEditingScript] = useState(true);
  const [fontSize, setFontSize] = useState(30);
  const [speed, setSpeed] = useState(28);
  const [scrolling, setScrolling] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");
  const [take, setTake] = useState<{ blob: Blob; url: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const scrollFrameRef = useRef(0);
  const scrollTimeRef = useRef(0);

  const stopStream = useCallback((target: MediaStream | null) => {
    target?.getTracks().forEach((track) => track.stop());
  }, []);

  const openCamera = useCallback(async (nextFacingMode = facingMode) => {
    setError("");
    stopStream(stream);
    let nextStream: MediaStream | null = null;
    let lastError: unknown;
    for (const video of getHighQualityCameraProfiles(nextFacingMode)) {
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video,
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        break;
      } catch (cause) {
        lastError = cause;
        if (cause instanceof DOMException && cause.name === "NotAllowedError") break;
      }
    }
    if (!nextStream) {
      setError(lastError instanceof DOMException && lastError.name === "NotAllowedError"
        ? "请在浏览器设置中允许使用摄像头和麦克风。"
        : "无法连接摄像头，请检查设备或换一个浏览器重试。");
      return null;
    }
    const cameraTrack = nextStream.getVideoTracks()[0];
    if (cameraTrack && "contentHint" in cameraTrack) cameraTrack.contentHint = "detail";
    setStream(nextStream);
    setStatus("preview");
    if (videoRef.current) {
      videoRef.current.srcObject = nextStream;
      await videoRef.current.play().catch(() => undefined);
    }
    return nextStream;
  }, [facingMode, stopStream, stream]);

  const switchCamera = useCallback(async () => {
    const nextFacingMode = facingMode === "user" ? "environment" : "user";
    setFacingMode(nextFacingMode);
    setMirrored(nextFacingMode === "user");
    await openCamera(nextFacingMode);
  }, [facingMode, openCamera]);

  const startRecording = useCallback(async () => {
    const activeStream = stream ?? await openCamera();
    if (!activeStream || typeof MediaRecorder === "undefined") {
      if (typeof MediaRecorder === "undefined") setError("当前浏览器不支持网页录制，请使用最新版 Safari 或 Chrome。");
      return;
    }
    take && URL.revokeObjectURL(take.url);
    setTake(null);
    const mimeType = getSupportedRecordingMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(activeStream, createHighQualityRecorderOptions(mimeType));
    } catch {
      recorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
    }
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
      setTake({ blob, url: URL.createObjectURL(blob) });
      setStatus("complete");
    };
    recorder.onerror = () => {
      window.clearInterval(timerRef.current);
      setError("录制被浏览器中断，请保留页面并重新尝试。");
    };
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    timerRef.current = window.setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 200);
    recorder.start(1000);
    setEditingScript(false);
    setStatus("recording");
  }, [openCamera, stream, take]);

  const stopRecording = useCallback(() => {
    window.clearInterval(timerRef.current);
    setScrolling(false);
    recorderRef.current?.stop();
  }, []);

  const saveTake = useCallback(async () => {
    if (!take) return;
    const extension = fileExtension(take.blob.type);
    const file = new File([take.blob], `take-one-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`, {
      type: take.blob.type,
    });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "TAKE ONE" }).catch(() => undefined);
      return;
    }
    const link = document.createElement("a");
    link.href = take.url;
    link.download = file.name;
    link.click();
  }, [take]);

  useEffect(() => {
    localStorage.setItem(SCRIPT_KEY, script);
  }, [script]);

  useEffect(() => {
    if (!scrolling) return;
    scrollTimeRef.current = performance.now();
    const scroll = (now: number) => {
      const elapsed = Math.min(50, now - scrollTimeRef.current);
      scrollTimeRef.current = now;
      if (promptRef.current) promptRef.current.scrollTop += speed * elapsed / 1000;
      scrollFrameRef.current = requestAnimationFrame(scroll);
    };
    scrollFrameRef.current = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(scrollFrameRef.current);
  }, [scrolling, speed]);

  useEffect(() => () => {
    window.clearInterval(timerRef.current);
    cancelAnimationFrame(scrollFrameRef.current);
    stopStream(stream);
  }, [stopStream, stream]);

  useEffect(() => () => {
    if (take) URL.revokeObjectURL(take.url);
  }, [take]);

  const settings = stream?.getVideoTracks()[0]?.getSettings();

  return (
    <main className="mobile-studio">
      <video
        ref={videoRef}
        className={`mobile-camera ${mirrored && facingMode === "user" ? "mirrored" : ""}`}
        autoPlay
        muted
        playsInline
      />
      {!stream && <div className="mobile-camera-placeholder"><span>TAKE ONE</span><small>手机提词拍摄</small></div>}

      <header className="mobile-studio-header">
        <strong>TAKE ONE</strong>
        <span>{formatCameraCapture(settings)}</span>
      </header>

      <section className={`mobile-teleprompter ${editingScript ? "editing" : ""}`}>
        <div className="mobile-teleprompter-title">
          <span>提词器 <small>不会录入视频</small></span>
          <button onClick={() => setEditingScript((value) => !value)}>{editingScript ? "完成" : "编辑"}</button>
        </div>
        {editingScript ? (
          <textarea
            value={script}
            onChange={(event) => setScript(event.target.value)}
            placeholder="把要说的话写在这里…"
            autoFocus
          />
        ) : (
          <div ref={promptRef} className="mobile-prompt-copy" style={{ fontSize }}>
            {script || "点击“编辑”输入提词稿。"}
            <div className="mobile-prompt-spacer" />
          </div>
        )}
        <footer>
          <label>字号 <input type="range" min="22" max="48" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} /></label>
          <label>速度 <input type="range" min="8" max="80" value={speed} onChange={(event) => setSpeed(Number(event.target.value))} /></label>
          {!editingScript && <button className={scrolling ? "active" : ""} onClick={() => setScrolling((value) => !value)}>{scrolling ? "暂停" : "滚动"}</button>}
        </footer>
      </section>

      {error && <div className="mobile-studio-error">{error}</div>}

      <div className="mobile-studio-controls">
        <button onClick={() => setMirrored((value) => !value)} disabled={facingMode === "environment"}>镜像</button>
        {status === "recording" ? (
          <button className="mobile-record-button recording" onClick={stopRecording} aria-label="停止录制"><i /></button>
        ) : (
          <button className="mobile-record-button" onClick={() => void startRecording()} aria-label="开始录制"><i /></button>
        )}
        <button onClick={() => void switchCamera()} disabled={status === "recording"}>翻转</button>
      </div>
      <div className="mobile-recording-state">
        <span className={status === "recording" ? "live" : ""} />
        {status === "recording" ? `录制中 ${formatTime(elapsedMs)}` : stream ? "准备就绪" : "点击录制连接摄像头"}
      </div>

      {take && status === "complete" && (
        <section className="mobile-take-sheet">
          <video src={take.url} controls playsInline />
          <div><strong>本次录制</strong><span>{formatTime(elapsedMs)} · {(take.blob.size / 1024 / 1024).toFixed(1)} MB</span></div>
          <button className="primary" onClick={() => void saveTake()}>保存视频</button>
          <button onClick={() => setStatus("preview")}>继续拍摄</button>
        </section>
      )}
    </main>
  );
}
