import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteMobileRecording,
  loadMobileRecordingBlob,
  loadMobileRecordings,
  migrateLegacyMobileRecordings,
  saveMobileRecording,
} from "./db";
import type { Take } from "./types";
import { getBeautyFilter, type MobileRecordingMeta } from "./mobileRecording";
import {
  createHighQualityRecorderOptions,
  formatCameraCapture,
  getHighQualityCameraProfiles,
  getSupportedRecordingMime,
  type CameraFacingMode,
} from "./recording/mediaQuality";

type MobileRecordingStatus = "idle" | "preview" | "recording" | "saving" | "complete";

const SCRIPT_KEY = "take-one-mobile-script";
const PROMPTER_SETTINGS_KEY = "take-one-mobile-prompter-settings";
const MOBILE_SCENE_ID = "__mobile_camera__";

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
  const [prompterCollapsed, setPrompterCollapsed] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");
  const [recordings, setRecordings] = useState<MobileRecordingMeta[]>([]);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const [playback, setPlayback] = useState<{ id: string; url: string; blob: Blob } | null>(null);
  const [beautyOpen, setBeautyOpen] = useState(false);
  const [smoothing, setSmoothing] = useState(0);
  const [brightness, setBrightness] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackVideoRef = useRef<HTMLVideoElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const scrollFrameRef = useRef(0);
  const scrollTimeRef = useRef(0);
  const beautyFrameRef = useRef(0);
  const beautyCanvasStreamRef = useRef<MediaStream | null>(null);
  const prompterRef = useRef<HTMLElement>(null);
  const prompterDragRef = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);

  const clampPrompterPosition = useCallback((x: number, y: number, width = prompterSettings.width, height = prompterSettings.height) => ({
    x: Math.min(Math.max(1, x), Math.max(1, 99 - width)),
    y: Math.min(Math.max(7, y), Math.max(7, 96 - height)),
  }), [prompterSettings.height, prompterSettings.width]);

  const stopStream = useCallback((target: MediaStream | null) => {
    target?.getTracks().forEach((track) => track.stop());
  }, []);

  const collapsePrompter = useCallback(() => {
    setScrolling(false);
    setPrompterSettingsOpen(false);
    setPrompterCollapsed(true);
  }, []);

  const releasePlayback = useCallback(() => {
    playbackVideoRef.current?.pause();
    if (playbackVideoRef.current) {
      playbackVideoRef.current.removeAttribute("src");
      playbackVideoRef.current.load();
    }
    setPlayback((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    setSelectedRecordingId(null);
  }, []);

  const closeRecordings = useCallback(() => {
    releasePlayback();
    setRecordingsOpen(false);
    setStatus((current) => current === "complete" ? "preview" : current);
  }, [releasePlayback]);

  const createBeautyRecordingStream = useCallback((cameraStream: MediaStream) => {
    if (!smoothing && !brightness) return cameraStream;
    const video = videoRef.current;
    if (!video || video.readyState < 2) return cameraStream;
    const settings = cameraStream.getVideoTracks()[0]?.getSettings();
    const canvas = document.createElement("canvas");
    canvas.width = settings.width ?? video.videoWidth ?? 1280;
    canvas.height = settings.height ?? video.videoHeight ?? 720;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return cameraStream;
    const render = () => {
      context.save();
      context.filter = getBeautyFilter(smoothing, brightness);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      context.restore();
      beautyFrameRef.current = requestAnimationFrame(render);
    };
    render();
    const canvasStream = canvas.captureStream(30);
    const videoTrack = canvasStream.getVideoTracks()[0];
    if (videoTrack && "contentHint" in videoTrack) videoTrack.contentHint = "motion";
    beautyCanvasStreamRef.current = canvasStream;
    return new MediaStream([...canvasStream.getVideoTracks(), ...cameraStream.getAudioTracks()]);
  }, [brightness, smoothing]);

  const stopBeautyPipeline = useCallback(() => {
    cancelAnimationFrame(beautyFrameRef.current);
    beautyCanvasStreamRef.current?.getVideoTracks().forEach((track) => track.stop());
    beautyCanvasStreamRef.current = null;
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
    const activeStream = stream;
    if (!activeStream || typeof MediaRecorder === "undefined") {
      if (!activeStream) setError("请先测试摄像头，确认画面后再开始录制。");
      if (typeof MediaRecorder === "undefined") setError("当前浏览器不支持网页录制，请使用最新版 Safari 或 Chrome。");
      return;
    }
    closeRecordings();
    const recordingStream = createBeautyRecordingStream(activeStream);
    const mimeType = getSupportedRecordingMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(recordingStream, createHighQualityRecorderOptions(mimeType));
    } catch {
      recorder = new MediaRecorder(recordingStream, mimeType ? { mimeType } : undefined);
    }
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      stopBeautyPipeline();
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
      chunksRef.current = [];
      recorderRef.current = null;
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
      void saveMobileRecording(take).then((recording) => {
        setRecordings((current) => [recording, ...current]);
        setSelectedRecordingId(take.id);
        setPlayback({ id: take.id, url: URL.createObjectURL(blob), blob });
        setRecordingsOpen(true);
        setStatus("complete");
      }).catch(() => {
        setStatus("preview");
        setError("视频已录制，但无法保存到浏览器本地存储。");
      });
    };
    recorder.onerror = () => {
      stopBeautyPipeline();
      window.clearInterval(timerRef.current);
      setError("录制被浏览器中断，请保留页面并重新尝试。");
    };
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    timerRef.current = window.setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 200);
    recorder.start(1000);
    setEditingScript(false);
    setBeautyOpen(false);
    setStatus("recording");
  }, [closeRecordings, createBeautyRecordingStream, stopBeautyPipeline, stream]);

  const stopRecording = useCallback(() => {
    window.clearInterval(timerRef.current);
    setScrolling(false);
    setStatus("saving");
    recorderRef.current?.stop();
  }, []);

  const openRecording = useCallback(async (recording: MobileRecordingMeta) => {
    if (playback?.id === recording.id) return;
    releasePlayback();
    const blob = await loadMobileRecordingBlob(recording);
    if (!blob) {
      setError("找不到这条视频文件，它可能已被浏览器清理。");
      return;
    }
    setSelectedRecordingId(recording.id);
    setPlayback({ id: recording.id, url: URL.createObjectURL(blob), blob });
  }, [playback?.id, releasePlayback]);

  const downloadRecording = useCallback(async (recording: MobileRecordingMeta) => {
    const blob = playback?.id === recording.id ? playback.blob : await loadMobileRecordingBlob(recording);
    if (!blob) {
      setError("找不到这条视频文件，它可能已被浏览器清理。");
      return;
    }
    const extension = fileExtension(blob.type);
    const file = new File([blob], `take-one-${new Date(recording.createdAt).toISOString().replace(/[:.]/g, "-")}.${extension}`, {
      type: blob.type,
    });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "TAKE ONE" }).catch(() => undefined);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }, [playback]);

  const removeRecording = useCallback(async (recording: MobileRecordingMeta) => {
    if (!window.confirm("删除这条录制？删除后无法恢复。")) return;
    if (playback?.id === recording.id) releasePlayback();
    await deleteMobileRecording(recording);
    setRecordings((current) => current.filter((item) => item.id !== recording.id));
    setSelectedRecordingId((current) => current === recording.id ? null : current);
  }, [playback?.id, releasePlayback]);

  useEffect(() => {
    localStorage.setItem(SCRIPT_KEY, script);
  }, [script]);

  useEffect(() => {
    localStorage.setItem(PROMPTER_SETTINGS_KEY, JSON.stringify(prompterSettings));
  }, [prompterSettings]);

  useEffect(() => {
    let cancelled = false;
    void migrateLegacyMobileRecordings(MOBILE_SCENE_ID).then(loadMobileRecordings).then((items) => {
      if (cancelled) return;
      setRecordings(items);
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
    stopBeautyPipeline();
    stopStream(stream);
  }, [stopBeautyPipeline, stopStream, stream]);

  const settings = stream?.getVideoTracks()[0]?.getSettings();
  const selectedRecording = recordings.find((recording) => recording.id === selectedRecordingId);
  const beautyActive = smoothing > 0 || brightness > 0;

  return (
    <main className="mobile-studio">
      <video
        ref={videoRef}
        className={`mobile-camera ${mirrored && facingMode === "user" ? "mirrored" : ""}`}
        style={{ filter: beautyActive ? getBeautyFilter(smoothing, brightness) : undefined }}
        autoPlay
        muted
        playsInline
      />
      {!stream && <div className="mobile-camera-placeholder"><span>TAKE ONE</span><small>手机提词拍摄</small></div>}

      <header className="mobile-studio-header">
        <strong>TAKE ONE</strong>
        <div>
          <span>{formatCameraCapture(settings)}</span>
          <button disabled={status === "recording" || status === "saving"} onClick={() => setRecordingsOpen(true)}>录制 {recordings.length}</button>
        </div>
      </header>

      {prompterCollapsed ? (
        <button
          className="mobile-prompter-restore"
          onClick={() => setPrompterCollapsed(false)}
          aria-label="显示提词器"
          aria-expanded="false"
        >
          <span>▤</span> 显示提词器
        </button>
      ) : <section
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
            <button onClick={collapsePrompter} aria-label="收起提词器">收起</button>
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
        </section>}

      {error && <div className="mobile-studio-error">{error}</div>}

      <div className="mobile-beauty-control">
        <button className={beautyActive ? "active" : ""} disabled={status === "recording" || status === "saving"} onClick={() => setBeautyOpen((value) => !value)}>美颜</button>
        {beautyOpen && (
          <div className="mobile-beauty-panel">
            <header><strong>轻美颜</strong><small>效果会录入视频</small></header>
            <label>磨皮 <b>{smoothing}</b><input type="range" min="0" max="3" step="1" value={smoothing} onChange={(event) => setSmoothing(Number(event.target.value))} /></label>
            <label>提亮 <b>{brightness}%</b><input type="range" min="0" max="15" step="1" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} /></label>
            <div className="mobile-face-slimming-note"><span>瘦脸</span><small>需要人脸关键点模型，暂未开启</small></div>
            <p>美颜会增加手机处理量；如果掉帧，把磨皮调回 0。</p>
          </div>
        )}
      </div>

      <div className="mobile-studio-controls">
        <button onClick={() => setMirrored((value) => !value)} disabled={facingMode === "environment"}>镜像</button>
        {status === "recording" ? (
          <button className="mobile-record-button recording" onClick={stopRecording} aria-label="停止录制"><i /></button>
        ) : status === "saving" ? (
          <button className="mobile-record-button saving" disabled aria-label="正在保存"><i>···</i></button>
        ) : !stream ? (
          <button className="mobile-record-button test-camera" onClick={() => void openCamera()} aria-label="测试摄像头"><i>◉</i></button>
        ) : (
          <button className="mobile-record-button" onClick={() => void startRecording()} aria-label="开始录制"><i /></button>
        )}
        <button onClick={() => void switchCamera()} disabled={status === "recording"}>翻转</button>
      </div>
      <div className="mobile-recording-state">
        <span className={status === "recording" ? "live" : ""} />
        {status === "recording" ? `录制中 ${formatTime(elapsedMs)}` : status === "saving" ? "正在保存视频…" : stream ? "画面确认完成 · 点击红色按钮录制" : "先测试摄像头"}
      </div>

      {recordingsOpen && (
        <section className="mobile-recordings-sheet">
          <header>
            <div><strong>录制文件</strong><span>{recordings.length} 条 · 保存在当前设备</span></div>
            <button onClick={closeRecordings}>×</button>
          </header>
          {playback && <video ref={playbackVideoRef} key={playback.id} src={playback.url} controls playsInline />}
          <div className="mobile-recordings-list">
            {recordings.length === 0 ? (
              <div className="mobile-recordings-empty">还没有录制文件</div>
            ) : recordings.map((recording, index) => (
              <article className={recording.id === selectedRecording?.id ? "active" : ""} key={recording.id}>
                <button className="mobile-recording-select" onClick={() => void openRecording(recording)}>
                  <i>▶</i>
                  <span><strong>Take {recordings.length - index}</strong><small>{new Date(recording.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {formatTime(recording.durationMs)} · {(recording.sizeBytes / 1024 / 1024).toFixed(1)} MB</small></span>
                </button>
                <button onClick={() => void downloadRecording(recording)}>保存</button>
                <button className="danger" onClick={() => void removeRecording(recording)}>删除</button>
              </article>
            ))}
          </div>
          <button className="mobile-recordings-close" onClick={closeRecordings}>继续拍摄</button>
        </section>
      )}
    </main>
  );
}
