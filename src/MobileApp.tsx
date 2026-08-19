import { useCallback, useEffect, useRef, useState } from "react";
import { deleteTake, loadTakes, saveTake } from "./db";
import type { Take } from "./types";
import {
  createHighQualityRecorderOptions,
  formatCameraCapture,
  getHighQualityCameraProfiles,
  getSupportedRecordingMime,
  type CameraFacingMode,
} from "./recording/mediaQuality";

type MobileRecordingStatus = "idle" | "preview" | "recording" | "complete";

const SCRIPT_KEY = "take-one-mobile-script";
const PROMPTER_SETTINGS_KEY = "take-one-mobile-prompter-settings";
const MOBILE_SCENE_ID = "__mobile_camera__";

type MobileRecording = Take & { url: string };
type PrompterSettings = {
  opacity: number;
  width: number;
  height: number;
  x: number;
  y: number;
};

const DEFAULT_PROMPTER_SETTINGS: PrompterSettings = {
  opacity: 86,
  width: 94,
  height: 42,
  x: 3,
  y: 9,
};

function loadPrompterSettings(): PrompterSettings {
  try {
    return { ...DEFAULT_PROMPTER_SETTINGS, ...JSON.parse(localStorage.getItem(PROMPTER_SETTINGS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_PROMPTER_SETTINGS;
  }
}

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
  const [prompterSettings, setPrompterSettings] = useState(loadPrompterSettings);
  const [prompterSettingsOpen, setPrompterSettingsOpen] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");
  const [recordings, setRecordings] = useState<MobileRecording[]>([]);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const scrollFrameRef = useRef(0);
  const scrollTimeRef = useRef(0);
  const prompterRef = useRef<HTMLElement>(null);
  const prompterDragRef = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);

  const clampPrompterPosition = useCallback((x: number, y: number, width = prompterSettings.width, height = prompterSettings.height) => ({
    x: Math.min(Math.max(1, x), Math.max(1, 99 - width)),
    y: Math.min(Math.max(7, y), Math.max(7, 96 - height)),
  }), [prompterSettings.height, prompterSettings.width]);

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
      const durationMs = Date.now() - startedAtRef.current;
      const take: Take = {
        id: crypto.randomUUID(),
        sceneId: MOBILE_SCENE_ID,
        createdAt: Date.now(),
        durationMs,
        mimeType: blob.type,
        sizeBytes: blob.size,
        blob,
      };
      void saveTake(take).then(() => {
        const recording = { ...take, url: URL.createObjectURL(blob) };
        setRecordings((current) => [recording, ...current]);
        setSelectedRecordingId(take.id);
        setRecordingsOpen(true);
        setStatus("complete");
      }).catch(() => setError("视频已录制，但无法保存到浏览器本地存储。"));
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
  }, [openCamera, stream]);

  const stopRecording = useCallback(() => {
    window.clearInterval(timerRef.current);
    setScrolling(false);
    recorderRef.current?.stop();
  }, []);

  const downloadRecording = useCallback(async (recording: MobileRecording) => {
    const extension = fileExtension(recording.blob.type);
    const file = new File([recording.blob], `take-one-${new Date(recording.createdAt).toISOString().replace(/[:.]/g, "-")}.${extension}`, {
      type: recording.blob.type,
    });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "TAKE ONE" }).catch(() => undefined);
      return;
    }
    const link = document.createElement("a");
    link.href = recording.url;
    link.download = file.name;
    link.click();
  }, []);

  const removeRecording = useCallback(async (recording: MobileRecording) => {
    if (!window.confirm("删除这条录制？删除后无法恢复。")) return;
    await deleteTake(recording.id);
    URL.revokeObjectURL(recording.url);
    setRecordings((current) => current.filter((item) => item.id !== recording.id));
    setSelectedRecordingId((current) => current === recording.id ? null : current);
  }, []);

  useEffect(() => {
    localStorage.setItem(SCRIPT_KEY, script);
  }, [script]);

  useEffect(() => {
    localStorage.setItem(PROMPTER_SETTINGS_KEY, JSON.stringify(prompterSettings));
  }, [prompterSettings]);

  useEffect(() => {
    let cancelled = false;
    void loadTakes(MOBILE_SCENE_ID).then((takes) => {
      if (cancelled) return;
      setRecordings(takes.map((take) => ({ ...take, url: URL.createObjectURL(take.blob) })));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!prompterDragRef.current) return;
      const nextX = prompterDragRef.current.x + (event.clientX - prompterDragRef.current.pointerX) / window.innerWidth * 100;
      const nextY = prompterDragRef.current.y + (event.clientY - prompterDragRef.current.pointerY) / window.innerHeight * 100;
      setPrompterSettings((current) => ({ ...current, ...clampPrompterPosition(nextX, nextY, current.width, current.height) }));
    };
    const stop = () => { prompterDragRef.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
  }, [clampPrompterPosition]);

  useEffect(() => {
    setPrompterSettings((current) => ({
      ...current,
      ...clampPrompterPosition(current.x, current.y, current.width, current.height),
    }));
  }, [clampPrompterPosition, prompterSettings.height, prompterSettings.width]);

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

  const settings = stream?.getVideoTracks()[0]?.getSettings();
  const selectedRecording = recordings.find((recording) => recording.id === selectedRecordingId) ?? recordings[0];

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
        <div>
          <span>{formatCameraCapture(settings)}</span>
          <button onClick={() => setRecordingsOpen(true)}>录制 {recordings.length}</button>
        </div>
      </header>

      <section
        ref={prompterRef}
        className={`mobile-teleprompter ${editingScript ? "editing" : ""}`}
        style={{
          left: `${prompterSettings.x}%`,
          top: `${prompterSettings.y}%`,
          width: `${prompterSettings.width}%`,
          height: `${prompterSettings.height}dvh`,
          opacity: prompterSettings.opacity / 100,
        }}
      >
        <div
          className="mobile-teleprompter-title"
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest("button")) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            prompterDragRef.current = {
              pointerX: event.clientX,
              pointerY: event.clientY,
              x: prompterSettings.x,
              y: prompterSettings.y,
            };
          }}
        >
          <span><i>⠿</i> 提词器 <small>拖动位置</small></span>
          <div>
            <button onClick={() => setPrompterSettingsOpen((value) => !value)}>设置</button>
            <button onClick={() => setEditingScript((value) => !value)}>{editingScript ? "完成" : "编辑"}</button>
          </div>
        </div>
        {prompterSettingsOpen && (
          <div className="mobile-prompter-settings">
            <label>透明度 <b>{prompterSettings.opacity}%</b><input type="range" min="35" max="100" value={prompterSettings.opacity} onChange={(event) => setPrompterSettings((current) => ({ ...current, opacity: Number(event.target.value) }))} /></label>
            <label>宽度 <b>{prompterSettings.width}%</b><input type="range" min="64" max="98" value={prompterSettings.width} onChange={(event) => setPrompterSettings((current) => ({ ...current, width: Number(event.target.value) }))} /></label>
            <label>高度 <b>{prompterSettings.height}%</b><input type="range" min="24" max="62" value={prompterSettings.height} onChange={(event) => setPrompterSettings((current) => ({ ...current, height: Number(event.target.value) }))} /></label>
            <label>字号 <b>{fontSize}px</b><input type="range" min="22" max="48" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} /></label>
            <label>滚动速度 <b>{speed}</b><input type="range" min="8" max="80" value={speed} onChange={(event) => setSpeed(Number(event.target.value))} /></label>
            <button onClick={() => setPrompterSettings(DEFAULT_PROMPTER_SETTINGS)}>复位窗口</button>
          </div>
        )}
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
          <span>提词内容不会录入视频</span>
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

      {recordingsOpen && (
        <section className="mobile-recordings-sheet">
          <header>
            <div><strong>录制文件</strong><span>{recordings.length} 条 · 保存在当前设备</span></div>
            <button onClick={() => { setRecordingsOpen(false); if (status === "complete") setStatus("preview"); }}>×</button>
          </header>
          {selectedRecording && <video key={selectedRecording.id} src={selectedRecording.url} controls playsInline />}
          <div className="mobile-recordings-list">
            {recordings.length === 0 ? (
              <div className="mobile-recordings-empty">还没有录制文件</div>
            ) : recordings.map((recording, index) => (
              <article className={recording.id === selectedRecording?.id ? "active" : ""} key={recording.id}>
                <button className="mobile-recording-select" onClick={() => setSelectedRecordingId(recording.id)}>
                  <i>▶</i>
                  <span><strong>Take {recordings.length - index}</strong><small>{new Date(recording.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {formatTime(recording.durationMs)} · {(recording.sizeBytes / 1024 / 1024).toFixed(1)} MB</small></span>
                </button>
                <button onClick={() => void downloadRecording(recording)}>保存</button>
                <button className="danger" onClick={() => void removeRecording(recording)}>删除</button>
              </article>
            ))}
          </div>
          <button className="mobile-recordings-close" onClick={() => { setRecordingsOpen(false); setStatus("preview"); }}>继续拍摄</button>
        </section>
      )}
    </main>
  );
}
