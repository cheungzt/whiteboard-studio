import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw, exportToCanvas } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { CJK_FONTS, LATIN_FONTS, compositeFamily } from "./fonts";
import { deleteTake, loadTakes, saveTake } from "./db";
import { useStudioStore } from "./store";
import { applyThemeToElements, getTheme, SHAPE_THEMES } from "./themes";
import type { AspectRatio, FontId, Scene, Take } from "./types";
import { useRecorder } from "./recording/useRecorder";

const formatTime = (ms: number) => {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

const EXCALIDRAW_UI_OPTIONS = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    toggleTheme: false,
  },
} as const;

const WhiteboardCanvas = memo(
  ({
    sceneId,
    initialData,
    colorTheme,
    onReady,
    onChange,
  }: {
    sceneId: string;
    initialData?: Scene["snapshot"];
    colorTheme: "light" | "dark";
    onReady: (api: any) => void;
    onChange: (elements: readonly any[], appState: any, files: any) => void;
  }) => (
    <Excalidraw
      key={sceneId}
      excalidrawAPI={onReady}
      initialData={initialData as any}
      onChange={onChange}
      UIOptions={EXCALIDRAW_UI_OPTIONS}
      theme={colorTheme}
    />
  ),
  (previous, next) =>
    previous.sceneId === next.sceneId &&
    previous.colorTheme === next.colorTheme,
);

type InspectorMode = "content" | "text" | "shapes";

function FontChoiceGrid({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: FontId;
  choices: typeof CJK_FONTS;
  onChange: (value: FontId) => void;
}) {
  return (
    <div className="font-choice-group">
      <span>{label}</span>
      <div className="font-choice-grid">
        {choices.map((font) => (
          <button
            key={font.id}
            className={value === font.id ? "active" : ""}
            onClick={() => onChange(font.id)}
            title={font.name}
          >
            <b style={{ fontFamily: font.family }}>
              {font.language === "中文" ? "字体" : "Ag"}
            </b>
            <small>{font.name}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function SceneSidebar({
  scenes,
  activeId,
  locked,
}: {
  scenes: Scene[];
  activeId: string;
  locked: boolean;
}) {
  const { addScene, removeScene, setActive, reorderScene } = useStudioStore();
  return (
    <aside className="scene-sidebar">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">PROJECT</span>
          <h2>我的讲解</h2>
        </div>
        <button className="icon-button" onClick={addScene} disabled={locked} aria-label="新增分镜">＋</button>
      </div>
      <div className="scene-list">
        {scenes.map((scene, index) => (
          <button
            key={scene.id}
            className={`scene-card ${scene.id === activeId ? "active" : ""}`}
            onClick={() => !locked && setActive(scene.id)}
          >
            <span className="scene-index">{String(index + 1).padStart(2, "0")}</span>
            <span className="scene-copy">
              <strong>{scene.title}</strong>
              <small>{scene.script || "还没有口播稿"}</small>
            </span>
            <span className="scene-actions">
              <span onClick={(event) => { event.stopPropagation(); reorderScene(scene.id, -1); }}>↑</span>
              <span onClick={(event) => { event.stopPropagation(); reorderScene(scene.id, 1); }}>↓</span>
              <span onClick={(event) => { event.stopPropagation(); removeScene(scene.id); }}>×</span>
            </span>
          </button>
        ))}
      </div>
      <button className="add-scene" onClick={addScene} disabled={locked}>＋ 新增分镜</button>
    </aside>
  );
}

function Inspector({
  scene,
  mode,
  setMode,
  update,
  applyTheme,
  selectionLabel,
}: {
  scene: Scene;
  mode: InspectorMode;
  setMode: (mode: InspectorMode) => void;
  update: (patch: Partial<Scene>) => void;
  applyTheme: (themeId: Scene["theme"]) => void;
  selectionLabel: string;
}) {
  const [textTarget, setTextTarget] = useState<"title" | "body">("title");
  const cjkValue = textTarget === "title" ? scene.titleCjk : scene.bodyCjk;
  const latinValue = textTarget === "title" ? scene.titleLatin : scene.bodyLatin;

  return (
    <aside className="inspector">
      <div className="inspector-head">
        <div>
          <span className="eyebrow">PROPERTIES</span>
          <strong>{selectionLabel}</strong>
        </div>
      </div>
      <div className="property-tabs">
        <button className={mode === "content" ? "active" : ""} onClick={() => setMode("content")}>
          <span>✎</span>内容
        </button>
        <button className={mode === "text" ? "active" : ""} onClick={() => setMode("text")}>
          <span>Aa</span>文字
        </button>
        <button className={mode === "shapes" ? "active" : ""} onClick={() => setMode("shapes")}>
          <span>◇</span>图形
        </button>
      </div>
      {mode === "content" && (
        <div className="panel-section scroll">
          <label className="field">
            <span>分镜名称</span>
            <input value={scene.title} onChange={(event) => update({ title: event.target.value })} />
          </label>
          <label className="field">
            <span>提词稿</span>
            <textarea
              className="script-field"
              value={scene.script}
              placeholder="把要说的话写在这里。提词器浮窗不会进入视频。"
              onChange={(event) => update({ script: event.target.value })}
            />
          </label>
          <div className="divider" />
          <span className="section-label">成片叠字</span>
          <label className="field">
            <span>标题</span>
            <input value={scene.headline} onChange={(event) => update({ headline: event.target.value })} />
          </label>
          <label className="field">
            <span>正文</span>
            <textarea className="short" value={scene.body} onChange={(event) => update({ body: event.target.value })} />
          </label>
        </div>
      )}
      {mode === "text" && (
        <div className="panel-section scroll">
          <div className="section-intro">
            <span className="section-label">成片文字</span>
            <p>中英文字体独立选择，修改会立即反映到成片预览。</p>
          </div>
          <div className="target-switch">
            <button className={textTarget === "title" ? "active" : ""} onClick={() => setTextTarget("title")}>标题</button>
            <button className={textTarget === "body" ? "active" : ""} onClick={() => setTextTarget("body")}>正文</button>
          </div>
          <FontChoiceGrid
            label="中文字体"
            value={cjkValue}
            choices={CJK_FONTS}
            onChange={(value) => update(textTarget === "title" ? { titleCjk: value } : { bodyCjk: value })}
          />
          <FontChoiceGrid
            label="English"
            value={latinValue}
            choices={LATIN_FONTS}
            onChange={(value) => update(textTarget === "title" ? { titleLatin: value } : { bodyLatin: value })}
          />
          <div className="type-preview">
            <span>当前搭配</span>
            <strong style={{ fontFamily: compositeFamily(cjkValue, latinValue) }}>
              讲清楚 / Make it clear.
            </strong>
          </div>
        </div>
      )}
      {mode === "shapes" && (
        <div className="panel-section scroll">
          <div className="section-intro">
            <span className="section-label">图形风格 · 黑白</span>
            <p>选中图形时只应用到选区；没有选区时应用到整张白板。</p>
          </div>
          <div className="theme-grid">
            {SHAPE_THEMES.map((theme) => (
              <button
                key={theme.id}
                className={`theme-card ${scene.theme === theme.id ? "active" : ""}`}
                onClick={() => applyTheme(theme.id)}
              >
                <span className="theme-preview" style={{ background: theme.canvas, color: theme.ink, borderRadius: theme.radius }}>
                  <i style={{ borderWidth: theme.strokeWidth }} />
                  <b style={{ borderWidth: theme.strokeWidth }} />
                </span>
                <span>
                  <strong>{theme.name}</strong>
                  <small>{theme.description}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function TeleprompterWindow({ script, onClose }: { script: string; onClose: () => void }) {
  const [position, setPosition] = useState(() => ({
    x: Math.max(24, Math.round(window.innerWidth / 2 - 280)),
    y: 76,
  }));
  const [opacity, setOpacity] = useState(0.86);
  const [fontSize, setFontSize] = useState(24);
  const drag = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      const nextX = drag.current.startX + event.clientX - drag.current.pointerX;
      const nextY = drag.current.startY + event.clientY - drag.current.pointerY;
      setPosition({
        x: Math.min(Math.max(12, nextX), window.innerWidth - 532),
        y: Math.min(Math.max(58, nextY), window.innerHeight - 150),
      });
    };
    const stop = () => { drag.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
  }, []);

  return (
    <section className="teleprompter-window" style={{ left: position.x, top: position.y, opacity }}>
      <header
        className="teleprompter-handle"
        onPointerDown={(event) => {
          drag.current = {
            pointerX: event.clientX,
            pointerY: event.clientY,
            startX: position.x,
            startY: position.y,
          };
        }}
      >
        <div><span className="drag-grip">⠿</span><strong>提词器</strong><small>不会录入画面</small></div>
        <button onPointerDown={(event) => event.stopPropagation()} onClick={onClose} aria-label="关闭提词器">×</button>
      </header>
      <div className="teleprompter-copy" style={{ fontSize }}>
        {script || "请在右侧「内容」面板中输入提词稿。"}
      </div>
      <footer>
        <label>
          <span>透明度</span>
          <input
            type="range"
            min="0.35"
            max="1"
            step="0.05"
            value={opacity}
            onChange={(event) => setOpacity(Number(event.target.value))}
          />
        </label>
        <div className="font-size-control">
          <button onClick={() => setFontSize((value) => Math.max(16, value - 2))}>A−</button>
          <button onClick={() => setFontSize((value) => Math.min(42, value + 2))}>A＋</button>
        </div>
      </footer>
    </section>
  );
}

export default function App() {
  const { scenes, activeId, hydrate, updateScene } = useStudioStore();
  const scene = scenes.find((item) => item.id === activeId) ?? scenes[0];
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [takes, setTakes] = useState<Take[]>([]);
  const [notice, setNotice] = useState("");
  const [excalidrawApi, setExcalidrawApi] = useState<any>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [inspectorMode, setInspectorMode] = useState<InspectorMode>("content");
  const [selectionLabel, setSelectionLabel] = useState("当前分镜");
  const whiteboardCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const outputCanvas = useRef<HTMLCanvasElement>(null);
  const cameraVideo = useRef<HTMLVideoElement>(null);
  const exportSeq = useRef(0);
  const snapshotKey = useRef("");
  const inspectorSignal = useRef("");
  const theme = getTheme(scene.theme);
  const titleFont = compositeFamily(scene.titleCjk, scene.titleLatin);
  const bodyFont = compositeFamily(scene.bodyCjk, scene.bodyLatin);

  const recorder = useRecorder({
    sceneId: scene.id,
    aspectRatio,
    whiteboardCanvas,
    cameraVideo,
    outputCanvas,
    background: theme.canvas,
    ink: theme.ink,
    headline: scene.headline,
    body: scene.body,
    headlineFont: titleFont,
    bodyFont,
  });

  const recordingLocked = ["countdown", "recording", "paused", "finalizing"].includes(recorder.status);

  useEffect(() => void hydrate(), [hydrate]);
  useEffect(() => void loadTakes(scene.id).then(setTakes), [scene.id]);

  useEffect(() => {
    if (!excalidrawApi || !scene.snapshot) return;
    excalidrawApi.updateScene({
      elements: scene.snapshot.elements,
      appState: { ...scene.snapshot.appState, viewBackgroundColor: theme.canvas },
    });
  }, [activeId, excalidrawApi]);

  const exportBoard = useCallback(
    async (elements: readonly any[], appState: any, files: any) => {
      const currentSeq = ++exportSeq.current;
      const selectedIds = Object.keys(appState.selectedElementIds ?? {}).filter(
        (id) => appState.selectedElementIds[id],
      );
      const selectedElements = elements.filter((element) => selectedIds.includes(element.id));
      const signal = `${appState.activeTool?.type ?? "selection"}:${selectedIds.sort().join(",")}`;
      if (signal !== inspectorSignal.current) {
        inspectorSignal.current = signal;
        if (appState.activeTool?.type === "text" || selectedElements.some((element) => element.type === "text")) {
          setInspectorMode("text");
          setSelectionLabel(selectedElements.length ? `已选 ${selectedElements.length} 个文字对象` : "文字工具");
        } else if (selectedElements.length) {
          setInspectorMode("shapes");
          setSelectionLabel(`已选 ${selectedElements.length} 个图形`);
        } else {
          setSelectionLabel("当前分镜");
        }
      }
      const nextSnapshotKey = elements
        .map((element) => `${element.id}:${element.version}:${element.isDeleted ? 1 : 0}`)
        .join("|");
      if (nextSnapshotKey !== snapshotKey.current) {
        snapshotKey.current = nextSnapshotKey;
        updateScene(scene.id, {
          snapshot: {
            elements,
            appState: {
              scrollX: appState.scrollX,
              scrollY: appState.scrollY,
              zoom: appState.zoom,
              viewBackgroundColor: theme.canvas,
            },
            files,
          },
        });
      }
      try {
        const canvas = await exportToCanvas({
          elements,
          appState: { ...appState, exportBackground: false, viewBackgroundColor: "transparent" },
          files,
          getDimensions: () => ({ width: 1400, height: 900, scale: 1 }),
        });
        if (currentSeq === exportSeq.current) {
          whiteboardCanvas.current = canvas;
          recorder.drawFrame();
        }
      } catch {
        setNotice("白板中有无法导出的素材；请移除跨域图片后再录制。");
      }
    },
    [recorder.drawFrame, scene.id, theme.canvas, updateScene],
  );

  const applyCurrentTheme = useCallback((themeId: Scene["theme"]) => {
    if (!excalidrawApi) return;
    const nextTheme = getTheme(themeId);
    const elements = excalidrawApi.getSceneElements();
    const selectedIds = excalidrawApi.getAppState().selectedElementIds ?? {};
    const hasSelection = Object.values(selectedIds).some(Boolean);
    const themed = hasSelection
      ? elements.map((element: any) =>
          selectedIds[element.id] ? applyThemeToElements([element], themeId)[0] : element,
        )
      : applyThemeToElements(elements, themeId);
    updateScene(scene.id, { theme: themeId });
    excalidrawApi.updateScene({
      elements: themed,
      appState: {
        viewBackgroundColor: nextTheme.canvas,
        currentItemStrokeColor: nextTheme.ink,
        currentItemBackgroundColor: "transparent",
        currentItemRoughness: nextTheme.roughness,
        currentItemStrokeWidth: nextTheme.strokeWidth,
        currentItemFillStyle: nextTheme.fillStyle,
      },
      captureUpdate: "IMMEDIATELY",
    });
    setNotice(`已把「${nextTheme.name}」应用到${hasSelection ? "选中图形" : "当前分镜"}。`);
  }, [excalidrawApi, scene.id, updateScene]);

  const finishTake = useCallback(async () => {
    const take = await recorder.stop();
    try {
      await saveTake(take);
      setTakes(await loadTakes(scene.id));
      recorder.markSaved();
      setNotice("Take 已保存在当前浏览器，也可以立即下载。");
    } catch {
      const url = URL.createObjectURL(take.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${scene.title}-unsaved.webm`;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice("浏览器本地空间不足，已直接下载本次 Take。");
    }
  }, [recorder, scene.id, scene.title]);

  const downloadTake = (take: Take, index: number) => {
    const sceneIndex = scenes.findIndex((item) => item.id === scene.id) + 1;
    const extension = take.mimeType.includes("mp4") ? "mp4" : "webm";
    const safeTitle = scene.title.replace(/[\\/:*?"<>|]/g, "-");
    const url = URL.createObjectURL(take.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${String(sceneIndex).padStart(2, "0")}-${safeTitle}-take-${String(takes.length - index).padStart(2, "0")}.${extension}`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const requestDevices = useCallback(() => {
    setPreviewVisible(true);
    void recorder.requestDevices();
  }, [recorder.requestDevices]);

  const beginTake = useCallback(() => {
    setPreviewVisible(true);
    if (scene.script) setTeleprompterOpen(true);
    void recorder.beginRecording();
  }, [recorder.beginRecording, scene.script]);

  const syncInspectorFromCanvas = useCallback(() => {
    window.setTimeout(() => {
      if (!excalidrawApi) return;
      const appState = excalidrawApi.getAppState();
      const selectedIds = appState.selectedElementIds ?? {};
      const selectedElements = excalidrawApi
        .getSceneElements()
        .filter((element: any) => selectedIds[element.id]);
      if (appState.activeTool?.type === "text" || selectedElements.some((element: any) => element.type === "text")) {
        setInspectorMode("text");
        setSelectionLabel(selectedElements.length ? `已选 ${selectedElements.length} 个文字对象` : "文字工具");
      } else if (selectedElements.length) {
        setInspectorMode("shapes");
        setSelectionLabel(`已选 ${selectedElements.length} 个图形`);
      }
    }, 0);
  }, [excalidrawApi]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        if (recorder.status === "recording" || recorder.status === "paused") void finishTake();
        else if (recorder.status === "preview" || recorder.status === "completed") beginTake();
      }
      if (event.key.toLowerCase() === "t" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setInspectorMode("text");
        setSelectionLabel("文字工具");
      }
      if (event.key.toLowerCase() === "p" && recorder.status === "recording") recorder.pause();
      else if (event.key.toLowerCase() === "p" && recorder.status === "paused") recorder.resume();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [beginTake, finishTake, recorder]);

  return (
    <>
      <div className="small-screen">
        <strong>请在桌面 Chrome 中打开</strong>
        <span>白板拍摄工作台需要至少 1180px 的窗口宽度。</span>
      </div>
      <main className={`app ${recordingLocked ? "is-recording" : ""}`}>
        <header className="topbar">
          <div className="brand"><span className="brand-mark">W</span><strong>Whiteboard Studio</strong><em>LOCAL</em></div>
          <div className="save-state"><span /> 已自动保存到本地</div>
          <div className="top-controls">
            <button className={`top-action ${previewVisible ? "active" : ""}`} onClick={() => setPreviewVisible((value) => !value)}>
              ▣ 成片预览
            </button>
            <button className={`top-action ${teleprompterOpen ? "active" : ""}`} onClick={() => setTeleprompterOpen((value) => !value)}>
              ☷ 提词器
            </button>
            <div className="ratio-control" aria-label="视频比例">
              {(["16:9", "3:4", "9:16"] as AspectRatio[]).map((ratio) => (
                <button key={ratio} className={aspectRatio === ratio ? "active" : ""} onClick={() => setAspectRatio(ratio)} disabled={recordingLocked}>{ratio}</button>
              ))}
            </div>
          </div>
        </header>
        <div className="workspace">
          <SceneSidebar scenes={scenes} activeId={activeId} locked={recordingLocked} />
          <section className="stage-column" onPointerDownCapture={syncInspectorFromCanvas}>
            <div className="infinite-canvas">
              <WhiteboardCanvas
                sceneId={scene.id}
                initialData={scene.snapshot}
                onReady={setExcalidrawApi}
                onChange={exportBoard}
                colorTheme={scene.theme === "chalk" ? "dark" : "light"}
              />
            </div>
            <div className="canvas-status">
              <span className="live-dot" />
              无限白板
              <small>滚轮缩放 · 空格拖动画布</small>
            </div>
            <div className={`preview-window ${previewVisible ? "" : "is-hidden"}`}>
              <header>
                <div>
                  <span className={recorder.status === "recording" ? "recording" : ""} />
                  <strong>{recorder.status === "recording" ? "正在录制" : recorder.status === "paused" ? "已暂停" : "成片预览"}</strong>
                  <small>{aspectRatio}</small>
                </div>
                <button onClick={() => setPreviewVisible(false)} aria-label="关闭成片预览">×</button>
              </header>
              <div className={`preview-viewport ratio-${aspectRatio.replace(":", "-")}`} style={{ background: theme.canvas }}>
                <canvas ref={outputCanvas} className="preview-canvas" aria-label="成片预览" />
                <video ref={cameraVideo} className={`camera-bubble ${recorder.mediaStream ? "visible" : ""}`} muted playsInline />
                {recorder.countdown > 0 && <div className="countdown">{recorder.countdown}</div>}
                {recorder.status === "paused" && <div className="paused-badge">PAUSED</div>}
              </div>
            </div>
            <div className="record-dock">
              <div className="timer"><span className={recorder.status === "recording" ? "recording" : ""} /> {formatTime(recorder.elapsedMs)}</div>
              {!recorder.mediaStream ? (
                <button className="primary" onClick={requestDevices}>开启摄像头与麦克风</button>
              ) : recorder.status === "recording" ? (
                <>
                  <button onClick={recorder.pause}>Ⅱ 暂停</button>
                  <button className="stop" onClick={() => void finishTake()}>■ 完成 Take</button>
                </>
              ) : recorder.status === "paused" ? (
                <>
                  <button onClick={recorder.resume}>▶ 继续</button>
                  <button className="stop" onClick={() => void finishTake()}>■ 完成 Take</button>
                </>
              ) : (
                <button className="record" onClick={beginTake}><span /> 开始录制</button>
              )}
              <small>⌘/Ctrl + Enter</small>
            </div>
            {(recorder.error || notice) && <div className={`notice ${recorder.error ? "error" : ""}`}>{recorder.error || notice}</div>}
          </section>
          <Inspector
            scene={scene}
            mode={inspectorMode}
            setMode={setInspectorMode}
            update={(patch) => updateScene(scene.id, patch)}
            applyTheme={applyCurrentTheme}
            selectionLabel={selectionLabel}
          />
        </div>
        <section className="takes-bar">
          <div><span className="eyebrow">TAKES</span><strong>{scene.title}</strong></div>
          <div className="take-list">
            {takes.length === 0 ? <span className="empty-takes">完成一次录制后，Take 会出现在这里</span> : takes.map((take, index) => (
              <article className="take" key={take.id}>
                <div><strong>Take {takes.length - index}</strong><small>{formatTime(take.durationMs)} · {(take.sizeBytes / 1_048_576).toFixed(1)} MB</small></div>
                <button onClick={() => downloadTake(take, index)}>下载</button>
                <button className="danger" onClick={async () => { await deleteTake(take.id); setTakes(await loadTakes(scene.id)); }}>删除</button>
              </article>
            ))}
          </div>
        </section>
        {teleprompterOpen && <TeleprompterWindow script={scene.script} onClose={() => setTeleprompterOpen(false)} />}
      </main>
    </>
  );
}
