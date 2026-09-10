import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteMobileRecording,
  loadMobileRecordingBlob,
  loadMobileRecordings,
  migrateLegacyMobileRecordings,
  beginMobileRecording,
  appendMobileChunk,
  finishMobileRecording,
} from "./db";
import { MobileChunkWriter, getMobileRecordingStream, type MobileRecordingMeta } from "./mobileRecording";
import {
  createHighQualityRecorderOptions,
  formatCameraCapture,
  getHighQualityCameraProfiles,
  getSupportedRecordingMime,
  type CameraFacingMode,
} from "./recording/mediaQuality";

type MobileRecordingStatus = "idle" | "preview" | "recording" | "saving" | "complete" | "connecting";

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
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(localStorage.getItem("take-one-mobile-font-size"));
    return saved >= 22 && saved <= 48 ? saved : 30;
  });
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackVideoRef = useRef<HTMLVideoElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraBusyRef = useRef(false);
  const playbackUrlRef = useRef<string | null>(null);
  const playbackRequestRef = useRef(0);
  const recoveryRef = useRef<{ meta: MobileRecordingMeta; chunks: Blob[] } | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportBusyRef = useRef(false);
  const exportUrlRef = useRef<string | null>(null);
  const lastScriptRef = useRef("");
  const [canUndoClear, setCanUndoClear] = useState(false);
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

  const collapsePrompter = useCallback(() => {
    setScrolling(false);
    setPrompterSettingsOpen(false);
    setPrompterCollapsed(true);
  }, []);

  const releasePlayback = useCallback(() => {
    playbackRequestRef.current++;
    playbackVideoRef.current?.pause();
    if (playbackVideoRef.current) {
      playbackVideoRef.current.removeAttribute("src");
      playbackVideoRef.current.load();
    }
    if (playbackUrlRef.current) URL.revokeObjectURL(playbackUrlRef.current);
    playbackUrlRef.current = null;
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportUrlRef.current = null;
    setPlayback(null);
    setSelectedRecordingId(null);
  }, []);

  const openCamera = useCallback(async (nextFacingMode = facingMode) => {
    if (cameraBusyRef.current || recorderRef.current) return null;
    cameraBusyRef.current = true;
    setStatus("connecting");
    setError("");
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    if (videoRef.current) videoRef.current.srcObject = null;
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
      cameraBusyRef.current = false;
      setStatus("idle");
      setError(lastError instanceof DOMException && lastError.name === "NotAllowedError"
        ? "请在浏览器设置中允许使用摄像头和麦克风。"
        : "无法连接摄像头，请检查设备或换一个浏览器重试。");
      return null;
    }
    const cameraTrack = nextStream.getVideoTracks()[0];
    if (cameraTrack && "contentHint" in cameraTrack) cameraTrack.contentHint = "detail";
    streamRef.current = nextStream;
    setStream(nextStream);
    setStatus("preview");
    if (videoRef.current) {
      videoRef.current.srcObject = nextStream;
      await videoRef.current.play().catch(() => undefined);
    }
    cameraBusyRef.current = false;
    return nextStream;
  }, [facingMode, stopStream]);

  const closeRecordings = useCallback(() => {
    if (recoveryRef.current) {
      if (!window.confirm("请先导出本次录像。确认已导出并继续拍摄？未写入的内容将被释放。")) return;
      recoveryRef.current = null;
      setRecovery(false);
    }
    releasePlayback();
    setRecordingsOpen(false);
    void openCamera();
  }, [releasePlayback, openCamera]);

  const showRecordings = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    if (videoRef.current) videoRef.current.srcObject = null;
    setRecordingsOpen(true);
  }, [stopStream]);

  const switchCamera = useCallback(async () => {
    const nextFacingMode = facingMode === "user" ? "environment" : "user";
    setFacingMode(nextFacingMode);
    setMirrored(nextFacingMode === "user");
    await openCamera(nextFacingMode);
  }, [facingMode, openCamera]);

  const startRecording = useCallback(async () => {
    if (recorderRef.current || cameraBusyRef.current) return;
    const activeStream = streamRef.current;
    if (!activeStream || typeof MediaRecorder === "undefined") {
      if (!activeStream) setError("请先测试摄像头，确认画面后再开始录制。");
      if (typeof MediaRecorder === "undefined") setError("当前浏览器不支持网页录制，请使用最新版 Safari 或 Chrome。");
      return;
    }
    if (recoveryRef.current) {
      setError("上一条录像有未保存内容，请先导出恢复文件。");
      return;
    }
    if (activeStream.getVideoTracks()[0]?.readyState !== "live") {
      await openCamera();
      setError("摄像头已重新连接，请确认画面后再录制。");
      return;
    }
    releasePlayback();
    setRecordingsOpen(false);
    setError("");
    setStatus("saving");
    cameraBusyRef.current = true;
    const recordingStream = getMobileRecordingStream(activeStream);
    const mimeType = getSupportedRecordingMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(recordingStream, createHighQualityRecorderOptions(mimeType));
    } catch {
      try {
        recorder = new MediaRecorder(recordingStream, mimeType ? { mimeType } : undefined);
      } catch {
        cameraBusyRef.current = false;
        setStatus("preview");
        setError("无法启动录制，请重新测试摄像头。");
        return;
      }
    }
    const meta: MobileRecordingMeta = {
      id: crypto.randomUUID(), mediaId: "", createdAt: Date.now(), durationMs: 0,
      mimeType: recorder.mimeType || mimeType || "video/webm", sizeBytes: 0,
      chunked: true, incomplete: true,
    };
    try {
      await beginMobileRecording(meta);
    } catch {
      cameraBusyRef.current = false;
      setStatus("preview");
      setError("本地空间不足或存储不可用，请导出并删除部分录像后再录制。");
      return;
    }
    const writer = new MobileChunkWriter(
      (blob, index) => appendMobileChunk(meta.id, blob, index, Date.now() - startedAtRef.current),
      () => {
        setError("存储空间不足或写入过慢，已停止录制。请先导出本次录像。");
        if (recorder.state !== "inactive") recorder.stop();
      },
    );
    recorder.ondataavailable = (event) => {
      writer.append(event.data);
    };
    recorder.onstop = () => {
      window.clearInterval(timerRef.current);
      setScrolling(false);
      setStatus("saving");
      recorderRef.current = null;
      const durationMs = Date.now() - startedAtRef.current;
      showRecordings();
      void (async () => {
        const unsaved = await writer.finish();
        try {
          if (unsaved.length) throw new Error("Unwritten chunks");
          await finishMobileRecording(meta.id, durationMs);
        } catch {
          recoveryRef.current = { meta: { ...meta, durationMs }, chunks: unsaved };
          setRecovery(true);
          setError("录像未完全保存，请点击“导出本次录像”，导出前不要刷新或关闭页面。");
        }
        try {
          setRecordings(await loadMobileRecordings());
        } catch {
          setError("无法读取录像列表，请先导出本次录像。");
        }
        setStatus("complete");
      })();
    };
    recorder.onerror = () => {
      window.clearInterval(timerRef.current);
      setError("录制被浏览器中断，请保留页面并重新尝试。");
    };
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    try {
      recorder.start(1000);
    } catch {
      cameraBusyRef.current = false;
      setStatus("preview");
      setError("录制启动失败，请重新测试摄像头。");
      void deleteMobileRecording(meta);
      return;
    }
    recorderRef.current = recorder;
    cameraBusyRef.current = false;
    timerRef.current = window.setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 1000);
    setEditingScript(false);
    setStatus("recording");
  }, [releasePlayback, openCamera, showRecordings]);

  const stopRecording = useCallback(() => {
    window.clearInterval(timerRef.current);
    setScrolling(false);
    setStatus("saving");
    if (recorderRef.current?.state !== "inactive") recorderRef.current?.stop();
  }, []);

  const openRecording = useCallback(async (recording: MobileRecordingMeta) => {
    if (playback?.id === recording.id) return;
    releasePlayback();
    const request = playbackRequestRef.current;
    let blob: Blob | undefined;
    try {
      blob = await loadMobileRecordingBlob(recording);
    } catch {
      setError("读取录像失败，请释放手机空间后重试。");
      return;
    }
    if (request !== playbackRequestRef.current) return;
    if (!blob) {
      setError("找不到这条视频文件，它可能已被浏览器清理。");
      return;
    }
    setSelectedRecordingId(recording.id);
    const url = URL.createObjectURL(blob);
    playbackUrlRef.current = url;
    setPlayback({ id: recording.id, url, blob });
  }, [playback?.id, releasePlayback]);

  const downloadRecording = useCallback(async (recording: MobileRecordingMeta) => {
    if (exportBusyRef.current) return;
    exportBusyRef.current = true;
    setExporting(true);
    try {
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
      try {
        await navigator.share({ files: [file], title: "TAKE ONE" });
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
      }
    }
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    const url = URL.createObjectURL(blob);
    exportUrlRef.current = url;
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError("导出失败，录像仍保存在本机。请释放手机空间后重试。");
    } finally {
      exportBusyRef.current = false;
      setExporting(false);
    }
  }, [playback]);

  const exportRecovery = useCallback(async () => {
    const pending = recoveryRef.current;
    if (!pending || exportBusyRef.current) return;
    exportBusyRef.current = true;
    setExporting(true);
    try {
      const stored = await loadMobileRecordingBlob(pending.meta);
      const blob = new Blob([...(stored ? [stored] : []), ...pending.chunks], { type: pending.meta.mimeType });
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
      const url = URL.createObjectURL(blob);
      exportUrlRef.current = url;
      const link = document.createElement("a");
      link.href = url;
      link.download = `take-one-recovery-${pending.meta.createdAt}.${fileExtension(blob.type)}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError("导出失败，请释放手机空间后重试，暂时不要关闭页面。");
    } finally {
      exportBusyRef.current = false;
      setExporting(false);
    }
  }, []);

  const removeRecording = useCallback(async (recording: MobileRecordingMeta) => {
    if (recoveryRef.current?.meta.id === recording.id) {
      setError("请先导出本次录像并确认继续拍摄，再删除记录。");
      return;
    }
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
    localStorage.setItem("take-one-mobile-font-size", String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem(PROMPTER_SETTINGS_KEY, JSON.stringify(prompterSettings));
  }, [prompterSettings]);

  useEffect(() => {
    let cancelled = false;
    void migrateLegacyMobileRecordings(MOBILE_SCENE_ID).then(loadMobileRecordings).then((items) => {
      if (cancelled) return;
      setRecordings(items);
    }).catch(() => setError("无法读取本地录像，请检查浏览器存储权限和手机剩余空间。"));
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
    if (recorderRef.current?.state !== "inactive") recorderRef.current?.stop();
    stopStream(streamRef.current);
    if (playbackUrlRef.current) URL.revokeObjectURL(playbackUrlRef.current);
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
  }, [stopStream]);

  const settings = stream?.getVideoTracks()[0]?.getSettings();
  const selectedRecording = recordings.find((recording) => recording.id === selectedRecordingId);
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
          <button disabled={status === "recording" || status === "saving" || status === "connecting"} onClick={showRecordings}>录制 {recordings.length}</button>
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
            style={{ fontSize }}
            value={script}
            onChange={(event) => {
              setScript(event.target.value);
              setCanUndoClear(false);
            }}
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
          <div>
            <button disabled={!script && !canUndoClear} onClick={() => {
              setScrolling(false);
              if (canUndoClear) {
                setScript(lastScriptRef.current);
                setCanUndoClear(false);
              } else {
                lastScriptRef.current = script;
                setScript("");
                setCanUndoClear(true);
                if (promptRef.current) promptRef.current.scrollTop = 0;
              }
            }}>{canUndoClear ? "撤销清空" : "清空文字"}</button>
          </div>
          {!editingScript && <button className={scrolling ? "active" : ""} onClick={() => setScrolling((value) => !value)}>{scrolling ? "暂停" : "滚动"}</button>}
        </footer>
        </section>}

      {error && !recordingsOpen && <div className="mobile-studio-error" role="alert">{error}</div>}

      <div className="mobile-studio-controls">
        <button onClick={() => setMirrored((value) => !value)} disabled={facingMode === "environment"}>镜像</button>
        {status === "recording" ? (
          <button className="mobile-record-button recording" onClick={stopRecording} aria-label="停止录制"><i /></button>
        ) : status === "saving" || status === "connecting" ? (
          <button className="mobile-record-button saving" disabled aria-label="正在保存"><i>···</i></button>
        ) : !stream ? (
          <button className="mobile-record-button test-camera" onClick={() => void openCamera()} aria-label="测试摄像头"><i>◉</i></button>
        ) : (
          <button className="mobile-record-button" onClick={() => void startRecording()} aria-label="开始录制"><i /></button>
        )}
        <button onClick={() => void switchCamera()} disabled={status === "recording" || status === "saving" || status === "connecting"}>翻转</button>
      </div>
      <div className="mobile-recording-state">
        <span className={status === "recording" ? "live" : ""} />
        {status === "recording" ? `录制中 ${formatTime(elapsedMs)}` : status === "saving" ? "正在保存视频…" : status === "connecting" ? "正在连接摄像头…" : stream ? "画面确认完成 · 点击红色按钮录制" : "先测试摄像头"}
      </div>

      {recordingsOpen && (
        <section className="mobile-recordings-sheet">
          <header>
            <div><strong>录制文件</strong><span>{recordings.length} 条 · 保存在当前设备</span></div>
            <button disabled={status === "saving" || exporting} onClick={closeRecordings}>×</button>
          </header>
          {error && <p className="mobile-recordings-error" role="alert">{error}</p>}
          {recovery && <button disabled={exporting} onClick={() => void exportRecovery()}>导出本次录像（未完全保存）</button>}
          {exporting && <p role="status">正在准备导出，请稍候…</p>}
          {playback && <video ref={playbackVideoRef} key={playback.id} src={playback.url} controls playsInline />}
          <div className="mobile-recordings-list">
            {recordings.length === 0 ? (
              <div className="mobile-recordings-empty">还没有录制文件</div>
            ) : recordings.map((recording, index) => (
              <article className={recording.id === selectedRecording?.id ? "active" : ""} key={recording.id}>
                <button className="mobile-recording-select" disabled={exporting} onClick={() => void openRecording(recording)}>
                  <i>▶</i>
                  <span><strong>Take {recordings.length - index}{recording.incomplete ? " · 录制中断" : ""}</strong><small>{new Date(recording.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {formatTime(recording.durationMs)} · {(recording.sizeBytes / 1024 / 1024).toFixed(1)} MB</small></span>
                </button>
                <button disabled={exporting} onClick={() => void downloadRecording(recording)}>保存</button>
                <button className="danger" disabled={exporting} onClick={() => void removeRecording(recording)}>删除</button>
              </article>
            ))}
          </div>
          <button className="mobile-recordings-close" disabled={status === "saving" || exporting} onClick={closeRecordings}>{status === "saving" ? "正在保存视频…" : "继续拍摄"}</button>
        </section>
      )}
    </main>
  );
}
