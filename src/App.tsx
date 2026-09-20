import { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Excalidraw,
  FONT_FAMILY,
  newElementWith,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { CJK_FONTS, LATIN_FONTS, compositeFamily, fontChoice } from "./fonts";
import { deleteTake, loadLocalMedia, loadTakes, saveLocalVideo, saveTake } from "./db";
import { useStudioStore } from "./store";
import { applyThemeToElements, getExcalidrawUiTheme, getTheme, SHAPE_THEMES } from "./themes";
import type { AspectRatio, FontId, Project, Scene, Take } from "./types";
import { useRecorder } from "./recording/useRecorder";
import {
  formatCameraCapture,
  getRecordingDimensions,
  HIGH_QUALITY_VIDEO_BITS_PER_SECOND,
} from "./recording/mediaQuality";
import { MediaPopover } from "./MediaPopover";
import { clipRectToCanvas, type CanvasRect } from "./recording/embedPlaceholder";
import {
  getCameraCornerPosition,
  getCameraPlacement,
  type CameraCorner,
  type CameraPosition,
} from "./recording/canvasGeometry";
import {
  describeEmbed,
  getLocalVideoId,
  makeLocalVideoLink,
  shouldRequestWebCapture,
  validateEmbedLink,
} from "./embeds";

const formatTime = (ms: number) => {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

function EmbedPreviewOverlay({
  visible,
  screenCaptureActive,
  dark,
}: {
  visible: boolean;
  screenCaptureActive: boolean;
  dark: boolean;
}) {
  const [rects, setRects] = useState<CanvasRect[]>([]);

  useEffect(() => {
    if (!visible || screenCaptureActive) {
      setRects([]);
      return;
    }

    let frame = 0;
    let signature = "";
    const measure = () => {
      const guide = document.querySelector<HTMLElement>(".capture-guide");
      if (guide) {
        const guideRect = guide.getBoundingClientRect();
        const containers = new Set<HTMLElement>();
        document.querySelectorAll<HTMLElement>(".remote-embed-placeholder, .remote-embed-frame")
          .forEach((embed) => {
            containers.add(
              embed.closest<HTMLElement>(".excalidraw__embeddable-container") ?? embed,
            );
          });
        const nextRects = [...containers]
          .map((embed) => clipRectToCanvas(
            embed.getBoundingClientRect(),
            guideRect,
            guideRect.width,
            guideRect.height,
          ))
          .filter((rect): rect is CanvasRect => rect !== null);
        const nextSignature = nextRects
          .map((rect) => [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(":"))
          .join("|");
        if (nextSignature !== signature) {
          signature = nextSignature;
          setRects(nextRects);
        }
      }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [screenCaptureActive, visible]);

  if (!visible || screenCaptureActive || rects.length === 0) return null;
  return (
    <div className={`embed-preview-overlay ${dark ? "dark" : ""}`} aria-hidden="true">
      {rects.map((rect, index) => (
        <div
          className="embed-preview-card"
          key={`${index}-${Math.round(rect.x)}-${Math.round(rect.y)}`}
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          <span className="embed-preview-play"><i /></span>
          <strong>网页 / 视频</strong>
          <small>开始录制后显示实际内容</small>
        </div>
      ))}
    </div>
  );
}

const EXCALIDRAW_UI_OPTIONS = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    toggleTheme: false,
  },
} as const;

const DEFAULT_CAPTURE_SIZES: Record<AspectRatio, number> = {
  "16:9": 90,
  "3:4": 80,
  "9:16": 80,
};

const CAMERA_LAYOUT_RATIOS: Record<AspectRatio, { width: number; height: number }> = {
  "16:9": { width: 16, height: 9 },
  "3:4": { width: 3, height: 4 },
  "9:16": { width: 9, height: 16 },
};

const CAMERA_POSITION_PRESETS: Array<{
  label: string;
  corner: CameraCorner;
}> = [
  { label: "左上", corner: "top-left" },
  { label: "右上", corner: "top-right" },
  { label: "左下", corner: "bottom-left" },
  { label: "右下", corner: "bottom-right" },
];

const WHITEBOARD_FONT_OPTIONS = [
  {
    id: "wenkai",
    name: "霞鹜文楷",
    language: "中文",
    family: FONT_FAMILY["Lilita One"],
    previewFamily: "LXGW WenKai",
  },
  {
    id: "marker",
    name: "霞鹜漫黑",
    language: "中文",
    family: FONT_FAMILY.Nunito,
    previewFamily: "LXGW Marker Gothic",
  },
  {
    id: "smiley",
    name: "得意黑",
    language: "中文",
    family: FONT_FAMILY["Comic Shanns"],
    previewFamily: "Smiley Sans",
  },
  {
    id: "architects",
    name: "Architects Daughter",
    language: "English",
    family: FONT_FAMILY.Virgil,
    previewFamily: "Architects Daughter",
  },
  {
    id: "excalifont",
    name: "Excalifont",
    language: "中文",
    family: FONT_FAMILY.Excalifont,
    previewFamily: "'Excalifont', 'Xiaolai', 'Segoe UI Emoji'",
  },
  {
    id: "permanent-marker",
    name: "Permanent Marker",
    language: "English",
    family: FONT_FAMILY.Cascadia,
    previewFamily: "Permanent Marker",
  },
  {
    id: "oswald",
    name: "Oswald",
    language: "English",
    family: FONT_FAMILY.Helvetica,
    previewFamily: "Oswald",
  },
] as const;

const WhiteboardCanvas = memo(
  ({
    sceneId,
    initialData,
    colorTheme,
    onReady,
    onChange,
    renderEmbeddable,
  }: {
    sceneId: string;
    initialData?: Scene["snapshot"];
    colorTheme: "light" | "dark";
    onReady: (api: any) => void;
    onChange: (elements: readonly any[], appState: any, files: any) => void;
    renderEmbeddable: (element: any) => JSX.Element | null;
  }) => (
    <Excalidraw
      key={sceneId}
      excalidrawAPI={onReady}
      initialData={initialData as any}
      langCode="zh-CN"
      onChange={onChange}
      validateEmbeddable={validateEmbedLink}
      renderEmbeddable={renderEmbeddable}
      UIOptions={EXCALIDRAW_UI_OPTIONS}
      theme={colorTheme}
    />
  ),
  (previous, next) =>
    previous.sceneId === next.sceneId &&
    previous.colorTheme === next.colorTheme &&
    previous.renderEmbeddable === next.renderEmbeddable,
);

type InspectorMode = "content" | "text" | "shapes";
type LockedViewport = { scrollX: number; scrollY: number; zoom: any };
type SelectedEmbed = { id: string; link: string };

const makeEmbeddableElement = (x: number, y: number, link: string) => ({
  id: crypto.randomUUID(),
  type: "embeddable" as const,
  x,
  y,
  width: 640,
  height: 360,
  angle: 0,
  strokeColor: "transparent",
  backgroundColor: "transparent",
  fillStyle: "solid" as const,
  strokeWidth: 1,
  strokeStyle: "solid" as const,
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  index: null,
  roundness: null,
  seed: Math.floor(Math.random() * 2_147_483_647),
  version: 1,
  versionNonce: Math.floor(Math.random() * 2_147_483_647),
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link,
  locked: false,
});

function LocalVideoEmbed({ mediaId }: { mediaId: string }) {
  const [source, setSource] = useState("");
  const [name, setName] = useState("本地视频");
  const [error, setError] = useState("");

  useEffect(() => {
    let objectUrl = "";
    let cancelled = false;
    void loadLocalMedia(mediaId).then((media) => {
      if (cancelled) return;
      if (!media) {
        setError("找不到本地视频，请重新上传");
        return;
      }
      objectUrl = URL.createObjectURL(media.blob);
      setName(media.name);
      setSource(objectUrl);
    }).catch(() => setError("本地视频读取失败"));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId]);

  if (error) return <div className="embed-error">{error}</div>;
  if (!source) return <div className="embed-loading">正在读取本地视频…</div>;
  return (
    <video
      className="local-video-embed"
      data-media-id={mediaId}
      controls
      playsInline
      preload="auto"
      src={source}
      aria-label={name}
      onLoadedMetadata={() => setError("")}
      onError={() => setError("浏览器无法播放这个视频编码。请使用 H.264/AAC 的 MP4 或 WebM。")}
    />
  );
}

function RemoteEmbed({ source, label, autoLoad }: { source: string; label: string; autoLoad: boolean }) {
  const [loaded, setLoaded] = useState(autoLoad);

  useEffect(() => {
    if (autoLoad) setLoaded(true);
  }, [autoLoad]);

  if (!loaded) {
    return (
      <div className="remote-embed-placeholder">
        <strong>{label}</strong>
        <span>按需加载，不会拖慢白板启动</span>
        <button type="button" onClick={() => setLoaded(true)}>点击加载</button>
        <a href={source} target="_blank" rel="noreferrer">新窗口打开</a>
      </div>
    );
  }
  return (
    <div className="remote-embed-frame">
      <iframe
        src={source}
        title={label}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
      <a href={source} target="_blank" rel="noreferrer">网页拒绝显示？新窗口打开</a>
    </div>
  );
}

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
            aria-label={`${label}：${font.name}`}
            aria-pressed={value === font.id}
            data-font-id={font.id}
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

function RangeNumberField({
  label,
  inputLabel,
  value,
  min,
  max,
  step,
  disabled = false,
  onChange,
}: {
  label: string;
  inputLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="range-number-field">
      <span>{label}</span>
      <div>
        <input
          aria-label={`${inputLabel}滑条`}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <input
          aria-label={inputLabel}
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
    </label>
  );
}

function SceneSidebar({
  projects,
  activeProjectId,
  scenes,
  activeId,
  locked,
  onClose,
}: {
  projects: Project[];
  activeProjectId: string;
  scenes: Scene[];
  activeId: string;
  locked: boolean;
  onClose: () => void;
}) {
  const {
    addProject,
    removeProject,
    renameProject,
    setActiveProject,
    addScene,
    removeScene,
    setActive,
    reorderScene,
  } = useStudioStore();
  const activeProject = projects.find((project) => project.id === activeProjectId) ?? projects[0];
  return (
    <aside className="scene-sidebar">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">PROJECTS</span>
          <h2>项目</h2>
        </div>
        <div className="panel-heading-actions">
          <button className="icon-button" onClick={addProject} disabled={locked} aria-label="新增项目">＋</button>
          <button className="icon-button panel-close" onClick={onClose} aria-label="收起项目面板">‹</button>
        </div>
      </div>
      <div className="project-list" aria-label="项目列表">
        {projects.map((project) => {
          const count = useStudioStore.getState().scenes.filter((scene) => scene.projectId === project.id).length;
          return (
            <div className="project-row" key={project.id}>
              <button
                className={`project-card ${project.id === activeProjectId ? "active" : ""}`}
                onClick={() => !locked && setActiveProject(project.id)}
              >
                <span className="project-folder">▰</span>
                <span><strong>{project.name}</strong><small>{count} 个分镜</small></span>
              </button>
              <button
                type="button"
                className="project-delete"
                aria-label={`删除项目：${project.name}`}
                title="删除项目及其中全部分镜"
                disabled={locked}
                onClick={() => {
                  if (window.confirm(`确定删除项目「${project.name}」及其中 ${count} 个分镜吗？此操作无法撤销。`)) {
                    removeProject(project.id);
                  }
                }}
              >
                🗑
              </button>
            </div>
          );
        })}
      </div>
      <label className="project-name-field">
        <span>当前项目</span>
        <input
          aria-label="项目名称"
          value={activeProject?.name ?? ""}
          disabled={locked}
          onChange={(event) => activeProject && renameProject(activeProject.id, event.target.value)}
        />
      </label>
      <div className="sidebar-section-heading">
        <span className="eyebrow">SCENES</span>
        <strong>分镜</strong>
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
              <span role="button" aria-label="分镜上移" title="上移" onClick={(event) => { event.stopPropagation(); reorderScene(scene.id, -1); }}>↑</span>
              <span role="button" aria-label="分镜下移" title="下移" onClick={(event) => { event.stopPropagation(); reorderScene(scene.id, 1); }}>↓</span>
              <span
                role="button"
                aria-label={`删除分镜：${scene.title}`}
                title={scenes.length === 1 ? "每个项目至少保留一个分镜" : "删除分镜"}
                className={`scene-delete ${scenes.length === 1 ? "disabled" : ""}`}
                onClick={(event) => {
                  event.stopPropagation();
                  if (scenes.length === 1) return;
                  if (window.confirm(`确定删除分镜「${scene.title}」吗？此操作无法撤销。`)) removeScene(scene.id);
                }}
              >🗑</span>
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
  selectedEmbed,
  onUpdateEmbed,
  onControlVideo,
  onClose,
}: {
  scene: Scene;
  mode: InspectorMode;
  setMode: (mode: InspectorMode) => void;
  update: (patch: Partial<Scene>) => void;
  applyTheme: (themeId: Scene["theme"]) => void;
  selectionLabel: string;
  selectedEmbed: SelectedEmbed | null;
  onUpdateEmbed: (id: string, link: string) => void;
  onControlVideo: (mediaId: string, action: "play" | "pause" | "restart") => void;
  onClose: () => void;
}) {
  const [textTarget, setTextTarget] = useState<"title" | "body">("title");
  const [embedDraft, setEmbedDraft] = useState("");
  const cjkValue = textTarget === "title" ? scene.titleCjk : scene.bodyCjk;
  const latinValue = textTarget === "title" ? scene.titleLatin : scene.bodyLatin;
  const lineHeight = textTarget === "title" ? scene.titleLineHeight : scene.bodyLineHeight;
  const fontSize = textTarget === "title" ? scene.titleFontSize : scene.bodyFontSize;
  const positionX = textTarget === "title" ? scene.titlePositionX : scene.bodyPositionX;
  const positionY = textTarget === "title" ? scene.titlePositionY : scene.bodyPositionY;
  const selectedLocalVideoId = getLocalVideoId(selectedEmbed?.link);

  useEffect(() => {
    setEmbedDraft(selectedEmbed?.link ?? "");
  }, [selectedEmbed?.id, selectedEmbed?.link]);

  return (
    <aside className="inspector">
      <div className="inspector-head">
        <div>
          <span className="eyebrow">PROPERTIES</span>
          <strong>{selectionLabel}</strong>
        </div>
        <button className="icon-button panel-close" onClick={onClose} aria-label="收起属性面板">›</button>
      </div>
      <div className="property-tabs">
        <button className={mode === "content" ? "active" : ""} onClick={() => setMode("content")}>
          <span>✎</span>内容
        </button>
        <button className={mode === "text" ? "active" : ""} onClick={() => setMode("text")}>
          <span>Aa</span>排版
        </button>
        <button className={mode === "shapes" ? "active" : ""} onClick={() => setMode("shapes")}>
          <span>◇</span>图形
        </button>
      </div>
      {mode === "content" && (
        <div className="panel-section scroll">
          {selectedEmbed && (
            <div className="embed-editor selected-media-editor">
              <label>{selectedLocalVideoId ? "已选本地视频" : "修改已选嵌入链接"}</label>
              {selectedLocalVideoId ? (
                <>
                  <div className="local-video-controls">
                    <button type="button" onClick={() => onControlVideo(selectedLocalVideoId, "play")}>▶ 播放</button>
                    <button type="button" onClick={() => onControlVideo(selectedLocalVideoId, "pause")}>Ⅱ 暂停</button>
                    <button type="button" onClick={() => onControlVideo(selectedLocalVideoId, "restart")}>↺ 从头播放</button>
                  </div>
                  <small>也可以双击白板中的视频进入交互模式，再使用视频自带控制条。</small>
                </>
              ) : (
                <>
                  <input
                    aria-label="修改嵌入链接"
                    value={embedDraft}
                    onChange={(event) => setEmbedDraft(event.target.value)}
                  />
                  <button type="button" onClick={() => onUpdateEmbed(selectedEmbed.id, embedDraft)}>
                    应用修改
                  </button>
                </>
              )}
            </div>
          )}
          <div className="divider" />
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
            <textarea
              aria-label="成片标题"
              className="short"
              value={scene.headline}
              onChange={(event) => update({ headline: event.target.value })}
            />
          </label>
          <label className="field">
            <span>正文</span>
            <textarea
              aria-label="成片正文"
              className="short"
              value={scene.body}
              onChange={(event) => update({ body: event.target.value })}
            />
          </label>
        </div>
      )}
      {mode === "text" && (
        <div className="panel-section scroll">
          <div className="section-intro">
            <span className="section-label">成片排版</span>
            <p>这里控制当前分镜录制画面中的标题与正文。白板内选中的文字请使用左侧属性栏。</p>
          </div>
          <div className="target-switch">
            <button
              className={textTarget === "title" ? "active" : ""}
              aria-pressed={textTarget === "title"}
              onClick={() => setTextTarget("title")}
            >
              标题
            </button>
            <button
              className={textTarget === "body" ? "active" : ""}
              aria-pressed={textTarget === "body"}
              onClick={() => setTextTarget("body")}
            >
              正文
            </button>
          </div>
          <div className="font-selection-summary" aria-live="polite">
            <span>{textTarget === "title" ? "标题字体" : "正文字体"}</span>
            <strong>{fontChoice(cjkValue)?.name} + {fontChoice(latinValue)?.name}</strong>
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
          <div className="spacing-controls">
            <RangeNumberField
              label={textTarget === "title" ? "标题行距" : "正文行距"}
              inputLabel={textTarget === "title" ? "标题行距" : "正文行距"}
              min={textTarget === "title" ? 0.9 : 1}
              max={textTarget === "title" ? 1.8 : 2.2}
              step={0.05}
              value={lineHeight}
              onChange={(value) => update(textTarget === "title"
                ? { titleLineHeight: value }
                : { bodyLineHeight: value })}
            />
            <div className="numeric-layout-controls">
              <RangeNumberField
                label="字号（画面宽度 %）"
                inputLabel={textTarget === "title" ? "标题字号" : "正文字号"}
                min={0.5}
                max={12}
                step={0.1}
                value={fontSize}
                onChange={(value) => update(textTarget === "title"
                  ? { titleFontSize: value }
                  : { bodyFontSize: value })}
              />
              <RangeNumberField
                label="X 位置（%）"
                inputLabel={textTarget === "title" ? "标题 X 位置" : "正文 X 位置"}
                min={0}
                max={100}
                step={0.5}
                value={positionX}
                onChange={(value) => update(textTarget === "title"
                  ? { titlePositionX: value }
                  : { bodyPositionX: value })}
              />
              <RangeNumberField
                label="Y 位置（%）"
                inputLabel={textTarget === "title" ? "标题 Y 位置" : "正文 Y 位置"}
                min={0}
                max={100}
                step={0.5}
                value={positionY}
                onChange={(value) => update(textTarget === "title"
                  ? { titlePositionY: value }
                  : { bodyPositionY: value })}
              />
            </div>
          </div>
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
            <p>切换后会立即应用到整张白板，并与录制画面保持一致。</p>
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
  const drag = useRef<{
    pointerX: number;
    pointerY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      const nextX = drag.current.startX + event.clientX - drag.current.pointerX;
      const nextY = drag.current.startY + event.clientY - drag.current.pointerY;
      setPosition({
        x: Math.min(Math.max(12, nextX), window.innerWidth - drag.current.width - 12),
        y: Math.min(Math.max(58, nextY), window.innerHeight - drag.current.height - 12),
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
          const rect = event.currentTarget.parentElement?.getBoundingClientRect();
          drag.current = {
            pointerX: event.clientX,
            pointerY: event.clientY,
            startX: position.x,
            startY: position.y,
            width: rect?.width ?? 520,
            height: rect?.height ?? 280,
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
        <small className="teleprompter-resize-hint">拖右下角缩放</small>
        <div className="font-size-control">
          <button onClick={() => setFontSize((value) => Math.max(16, value - 2))}>A−</button>
          <button onClick={() => setFontSize((value) => Math.min(42, value + 2))}>A＋</button>
        </div>
      </footer>
    </section>
  );
}

function RecordingsModal({
  takes,
  onClose,
  onDownload,
  onDelete,
}: {
  takes: Take[];
  onClose: () => void;
  onDownload: (take: Take, index: number) => void;
  onDelete: (take: Take) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(() => takes[0]?.id ?? "");
  const [previewUrl, setPreviewUrl] = useState("");
  const selectedTake = takes.find((take) => take.id === selectedId) ?? takes[0];

  useEffect(() => {
    if (!selectedTake) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(selectedTake.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedTake]);

  useEffect(() => {
    if (takes.length && !takes.some((take) => take.id === selectedId)) {
      setSelectedId(takes[0].id);
    }
  }, [selectedId, takes]);

  return (
    <div className="recordings-modal-backdrop" role="presentation" onPointerDown={onClose}>
      <section className="recordings-modal" role="dialog" aria-modal="true" aria-label="录制文件" onPointerDown={(event) => event.stopPropagation()}>
        <header>
          <div>
            <span className="eyebrow">RECORDINGS</span>
            <h2>录制文件</h2>
          </div>
          <button onClick={onClose} aria-label="关闭录制文件">×</button>
        </header>
        {selectedTake && previewUrl ? (
          <div className="recordings-content">
            <div className="recording-preview">
              <video controls playsInline src={previewUrl} />
              <div>
                <strong>当前录制</strong>
                <span>{formatTime(selectedTake.durationMs)} · {(selectedTake.sizeBytes / 1_048_576).toFixed(1)} MB</span>
                <button className="download-recording" onClick={() => onDownload(selectedTake, takes.indexOf(selectedTake))}>
                  下载视频
                </button>
              </div>
            </div>
            <div className="recording-file-list">
              {takes.map((take, index) => (
                <article
                  key={take.id}
                  className={take.id === selectedTake.id ? "active" : ""}
                >
                  <button className="recording-file-select" onClick={() => setSelectedId(take.id)}>
                    <span>
                      <strong>录制 {takes.length - index}</strong>
                      <small>{formatTime(take.durationMs)} · {(take.sizeBytes / 1_048_576).toFixed(1)} MB</small>
                    </span>
                  </button>
                  <button
                    className="recording-file-delete"
                    onClick={() => void onDelete(take)}
                  >
                    删除
                  </button>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div className="recordings-empty">
            <strong>还没有录制文件</strong>
            <span>开启摄像头与麦克风，完成一次录制后会自动出现在这里。</span>
          </div>
        )}
      </section>
    </div>
  );
}

export default function App() {
  const { projects, activeProjectId, scenes, activeId, hydrate, updateScene } = useStudioStore();
  const activeScenes = scenes.filter((item) => item.projectId === activeProjectId);
  const scene = scenes.find((item) => item.id === activeId) ?? scenes[0];
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [takes, setTakes] = useState<Take[]>([]);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [mediaPopoverOpen, setMediaPopoverOpen] = useState(false);
  const embedToolActiveRef = useRef(false);
  const [notice, setNotice] = useState("");
  const [excalidrawApi, setExcalidrawApi] = useState<any>(null);
  const [captureGuideVisible, setCaptureGuideVisible] = useState(false);
  const [captureLocked, setCaptureLocked] = useState(false);
  const [captureSizes, setCaptureSizes] = useState(DEFAULT_CAPTURE_SIZES);
  const [cameraScale, setCameraScale] = useState(20);
  const [cameraBorderWidth, setCameraBorderWidth] = useState(8);
  const [cameraMirrored, setCameraMirrored] = useState(true);
  const [cameraPosition, setCameraPosition] = useState<CameraPosition>(() =>
    getCameraCornerPosition(16, 9, 0.2, "bottom-right"),
  );
  const [cameraPositionLocked, setCameraPositionLocked] = useState(false);
  const [cameraSettingsOpen, setCameraSettingsOpen] = useState(false);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [inspectorMode, setInspectorMode] = useState<InspectorMode>("content");
  const [selectionLabel, setSelectionLabel] = useState("当前分镜");
  const [selectedEmbed, setSelectedEmbed] = useState<SelectedEmbed | null>(null);
  const [selectedTextFontFamily, setSelectedTextFontFamily] = useState<number | null>(null);
  const [fontPanelHost, setFontPanelHost] = useState<HTMLElement | null>(null);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontMenuPosition, setFontMenuPosition] = useState({ left: 0, top: 0, width: 0 });
  const [screenCaptureStream, setScreenCaptureStream] = useState<MediaStream | null>(null);
  const [webCapturePending, setWebCapturePending] = useState(false);
  const [startAfterWebCapture, setStartAfterWebCapture] = useState(false);
  const [startAfterDevices, setStartAfterDevices] = useState(false);
  const whiteboardCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const outputCanvas = useRef<HTMLCanvasElement>(null);
  const cameraVideo = useRef<HTMLVideoElement>(null);
  const screenCaptureVideo = useRef<HTMLVideoElement>(null);
  const drawFrameRef = useRef<() => void>(() => {});
  const excalidrawApiRef = useRef<any>(null);
  const captureLockedRef = useRef(false);
  const lockedViewportRef = useRef<LockedViewport | null>(null);
  const captureResizeRef = useRef<{
    ratio: AspectRatio;
    centerX: number;
    centerY: number;
    stageWidth: number;
    stageHeight: number;
  } | null>(null);
  const cameraPositionDragRef = useRef<DOMRect | null>(null);
  const cameraSettingsRef = useRef<HTMLDivElement>(null);
  const mediaPopoverRef = useRef<HTMLDivElement>(null);
  const fontPickerRef = useRef<HTMLDivElement>(null);
  const snapshotKey = useRef("");
  const inspectorSignal = useRef("");
  const theme = getTheme(scene.theme);
  const titleFont = compositeFamily(scene.titleCjk, scene.titleLatin);
  const bodyFont = compositeFamily(scene.bodyCjk, scene.bodyLatin);

  const clampCameraPosition = useCallback((position: CameraPosition) => {
    const ratio = CAMERA_LAYOUT_RATIOS[aspectRatio];
    const placement = getCameraPlacement(
      ratio.width,
      ratio.height,
      cameraScale / 100,
      position,
    );
    return {
      x: placement.centerXPercent,
      y: placement.centerYPercent,
    };
  }, [aspectRatio, cameraScale]);

  const moveCameraToPointer = useCallback((clientX: number, clientY: number, guideRect: DOMRect) => {
    if (!guideRect.width || !guideRect.height) return;
    const diameter = Math.min(guideRect.width, guideRect.height) * cameraScale / 100;
    const radiusX = diameter / 2 / guideRect.width * 100;
    const radiusY = diameter / 2 / guideRect.height * 100;
    const x = (clientX - guideRect.left) / guideRect.width * 100;
    const y = (clientY - guideRect.top) / guideRect.height * 100;
    setCameraPosition({
      x: Math.min(100 - radiusX, Math.max(radiusX, x)),
      y: Math.min(100 - radiusY, Math.max(radiusY, y)),
    });
  }, [cameraScale]);

  const moveCameraToCorner = useCallback((corner: CameraCorner) => {
    const ratio = CAMERA_LAYOUT_RATIOS[aspectRatio];
    setCameraPosition(getCameraCornerPosition(
      ratio.width,
      ratio.height,
      cameraScale / 100,
      corner,
    ));
  }, [aspectRatio, cameraScale]);

  useEffect(() => {
    const canvasRoot = document.querySelector<HTMLElement>(".infinite-canvas");
    if (!canvasRoot) return;
    const syncHost = () => {
      const menu = canvasRoot.querySelector<HTMLElement>(".App-menu__left");
      if (!menu) {
        setFontPanelHost(null);
        return;
      }
      const fontSizeFieldset = Array.from(menu.querySelectorAll<HTMLElement>("fieldset"))
        .find((fieldset) => fieldset.querySelector('[data-testid="fontSize-small"]'));
      if (!fontSizeFieldset) {
        setFontPanelHost(null);
        return;
      }
      let nextHost = menu.querySelector<HTMLElement>(".whiteboard-font-host");
      if (!nextHost) {
        nextHost = document.createElement("div");
        nextHost.className = "whiteboard-font-host";
      }
      if (fontSizeFieldset.nextElementSibling !== nextHost) {
        fontSizeFieldset.insertAdjacentElement("afterend", nextHost);
      }
      setFontPanelHost((current) => current === nextHost ? current : nextHost);
    };
    syncHost();
    const observer = new MutationObserver(syncHost);
    observer.observe(canvasRoot, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      canvasRoot.querySelector(".whiteboard-font-host")?.remove();
    };
  }, [excalidrawApi, scene.id]);

  useEffect(() => setFontPickerOpen(false), [activeId, selectedTextFontFamily]);

  useEffect(() => {
    if (!mediaPopoverOpen) return;
    setCameraSettingsOpen(false);
    setFontPickerOpen(false);
  }, [mediaPopoverOpen]);

  useEffect(() => {
    const closeFloatingPanels = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (cameraSettingsOpen && !cameraSettingsRef.current?.contains(event.target)) {
        setCameraSettingsOpen(false);
      }
      if (mediaPopoverOpen && !mediaPopoverRef.current?.contains(event.target)) {
        setMediaPopoverOpen(false);
      }
      if (fontPickerOpen && !fontPickerRef.current?.contains(event.target)) {
        setFontPickerOpen(false);
      }
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setCameraSettingsOpen(false);
      setMediaPopoverOpen(false);
      setFontPickerOpen(false);
    };
    document.addEventListener("pointerdown", closeFloatingPanels);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("pointerdown", closeFloatingPanels);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, [cameraSettingsOpen, fontPickerOpen, mediaPopoverOpen]);

  const captureVisibleBoard = useCallback(() => {
    const source = document.querySelector<HTMLCanvasElement>(
      ".infinite-canvas canvas.excalidraw__canvas.static",
    );
    const guide = document.querySelector<HTMLElement>(".capture-guide");
    if (!source || !guide || !source.width || !source.height) return;
    const sourceRect = source.getBoundingClientRect();
    const guideRect = guide.getBoundingClientRect();
    if (!sourceRect.width || !sourceRect.height || !guideRect.width || !guideRect.height) return;

    const pixelRatioX = source.width / sourceRect.width;
    const pixelRatioY = source.height / sourceRect.height;
    const sx = Math.max(0, (guideRect.left - sourceRect.left) * pixelRatioX);
    const sy = Math.max(0, (guideRect.top - sourceRect.top) * pixelRatioY);
    const sw = Math.min(guideRect.width * pixelRatioX, source.width - sx);
    const sh = Math.min(guideRect.height * pixelRatioY, source.height - sy);
    if (sw <= 0 || sh <= 0) return;

    const target = whiteboardCanvas.current;
    const { width, height } = getRecordingDimensions(aspectRatio);
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
    }
    const context = target.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    const sharedScreen = screenCaptureVideo.current;
    if (screenCaptureStream && sharedScreen && sharedScreen.readyState >= 2) {
      const screenScaleX = sharedScreen.videoWidth / window.innerWidth;
      const screenScaleY = sharedScreen.videoHeight / window.innerHeight;
      context.drawImage(
        sharedScreen,
        guideRect.left * screenScaleX,
        guideRect.top * screenScaleY,
        guideRect.width * screenScaleX,
        guideRect.height * screenScaleY,
        0,
        0,
        width,
        height,
      );
      return;
    }
    context.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);

    document.querySelectorAll<HTMLVideoElement>(".local-video-embed").forEach((video) => {
      if (video.readyState < 2) return;
      const rect = video.getBoundingClientRect();
      const left = Math.max(rect.left, guideRect.left);
      const top = Math.max(rect.top, guideRect.top);
      const right = Math.min(rect.right, guideRect.right);
      const bottom = Math.min(rect.bottom, guideRect.bottom);
      if (right <= left || bottom <= top) return;

      const coverScale = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
      const visibleSourceWidth = rect.width / coverScale;
      const visibleSourceHeight = rect.height / coverScale;
      const cropX = (video.videoWidth - visibleSourceWidth) / 2;
      const cropY = (video.videoHeight - visibleSourceHeight) / 2;
      const sourceX = cropX + (left - rect.left) / coverScale;
      const sourceY = cropY + (top - rect.top) / coverScale;
      const sourceWidth = (right - left) / coverScale;
      const sourceHeight = (bottom - top) / coverScale;
      const targetX = (left - guideRect.left) / guideRect.width * width;
      const targetY = (top - guideRect.top) / guideRect.height * height;
      const targetWidth = (right - left) / guideRect.width * width;
      const targetHeight = (bottom - top) / guideRect.height * height;
      context.drawImage(
        video,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        targetX,
        targetY,
        targetWidth,
        targetHeight,
      );
    });
  }, [aspectRatio, screenCaptureStream]);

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
    titleLineHeight: scene.titleLineHeight ?? 1.05,
    bodyLineHeight: scene.bodyLineHeight ?? 1.35,
    titleFontSize: scene.titleFontSize ?? 4.5,
    bodyFontSize: scene.bodyFontSize ?? 2.2,
    titlePositionX: scene.titlePositionX ?? 6,
    titlePositionY: scene.titlePositionY ?? 15,
    bodyPositionX: scene.bodyPositionX ?? 6,
    bodyPositionY: scene.bodyPositionY ?? 23,
    captureWhiteboard: captureVisibleBoard,
    cameraScale: cameraScale / 100,
    cameraBorderWidth,
    cameraMirrored,
    cameraPosition,
    sharedScreenStream: screenCaptureStream,
  });
  const cameraCaptureSettings = recorder.mediaStream?.getVideoTracks()[0]?.getSettings();
  drawFrameRef.current = recorder.drawFrame;

  const recordingLocked = ["countdown", "recording", "paused", "finalizing"].includes(recorder.status);

  useEffect(() => void hydrate(), [hydrate]);
  useEffect(() => void loadTakes(scene.id).then(setTakes), [scene.id]);
  useEffect(() => {
    captureLockedRef.current = false;
    lockedViewportRef.current = null;
    setCaptureLocked(false);
  }, [activeId]);

  useEffect(() => () => {
    screenCaptureStream?.getTracks().forEach((track) => track.stop());
  }, [screenCaptureStream]);

  useEffect(() => {
    if (!excalidrawApi || !scene.snapshot) return;
    excalidrawApi.updateScene({
      elements: scene.snapshot.elements,
      appState: { ...scene.snapshot.appState, viewBackgroundColor: theme.canvas },
    });
  }, [activeId, excalidrawApi, scene.snapshot, theme.canvas]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      captureVisibleBoard();
      drawFrameRef.current();
    });
    return () => cancelAnimationFrame(frame);
  }, [aspectRatio, cameraBorderWidth, cameraMirrored, cameraPosition, cameraScale, captureGuideVisible, captureSizes, captureVisibleBoard, theme.canvas]);

  useEffect(() => {
    setCameraPosition((current) => clampCameraPosition(current));
  }, [clampCameraPosition]);

  useEffect(() => {
    const resize = (event: PointerEvent) => {
      const drag = captureResizeRef.current;
      if (!drag) return;
      const landscape = drag.ratio === "16:9";
      const pixels = landscape
        ? Math.abs(event.clientX - drag.centerX) * 2
        : Math.abs(event.clientY - drag.centerY) * 2;
      const stageSize = landscape ? drag.stageWidth : drag.stageHeight;
      const nextSize = Math.min(96, Math.max(40, pixels / stageSize * 100));
      setCaptureSizes((current) => ({ ...current, [drag.ratio]: nextSize }));
    };
    const stop = () => { captureResizeRef.current = null; };
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!cameraPositionDragRef.current) return;
      moveCameraToPointer(event.clientX, event.clientY, cameraPositionDragRef.current);
    };
    const stop = () => { cameraPositionDragRef.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [moveCameraToPointer]);

  const exportBoard = useCallback(
    (elements: readonly any[], appState: any, files: any) => {
      const lockedViewport = lockedViewportRef.current;
      const appZoom = appState.zoom?.value ?? appState.zoom;
      const lockedZoom = lockedViewport?.zoom?.value ?? lockedViewport?.zoom;
      const viewportMoved = Boolean(
        captureLockedRef.current &&
        lockedViewport &&
        (
          Math.abs(appState.scrollX - lockedViewport.scrollX) > 0.01 ||
          Math.abs(appState.scrollY - lockedViewport.scrollY) > 0.01 ||
          Math.abs(appZoom - lockedZoom) > 0.0001
        ),
      );
      if (viewportMoved && lockedViewport) {
        excalidrawApiRef.current?.updateScene({
          appState: {
            scrollX: lockedViewport.scrollX,
            scrollY: lockedViewport.scrollY,
            zoom: lockedViewport.zoom,
          },
        });
      }
      const stableScrollX = viewportMoved && lockedViewport ? lockedViewport.scrollX : appState.scrollX;
      const stableScrollY = viewportMoved && lockedViewport ? lockedViewport.scrollY : appState.scrollY;
      const stableZoom = viewportMoved && lockedViewport ? lockedViewport.zoom : appState.zoom;
      const selectedIds = Object.keys(appState.selectedElementIds ?? {}).filter(
        (id) => appState.selectedElementIds[id],
      );
      const selectedElements = elements.filter((element) => selectedIds.includes(element.id));
      const embed = selectedElements.find((element) => element.type === "embeddable" && element.link);
      const selectedText = selectedElements.find((element) => element.type === "text");
      const embedToolActive = appState.activeTool?.type === "embeddable";
      if (embedToolActive && !embedToolActiveRef.current) {
        embedToolActiveRef.current = true;
        setMediaPopoverOpen(true);
        window.requestAnimationFrame(() => {
          excalidrawApiRef.current?.setActiveTool({ type: "selection" });
        });
      } else if (!embedToolActive) {
        embedToolActiveRef.current = false;
      }
      const nextTextFontFamily = selectedText?.fontFamily
        ?? (appState.activeTool?.type === "text" ? appState.currentItemFontFamily : null);
      if (nextTextFontFamily != null) {
        setSelectedTextFontFamily((current) => current === nextTextFontFamily ? current : nextTextFontFamily);
      }
      setSelectedEmbed((current) => {
        if (!embed) return current === null ? current : null;
        if (current && current.id === embed.id && current.link === embed.link) return current;
        return { id: embed.id, link: embed.link };
      });
      const signal = `${appState.activeTool?.type ?? "selection"}:${selectedIds.sort().join(",")}`;
      if (signal !== inspectorSignal.current) {
        inspectorSignal.current = signal;
        if (embed) {
          setInspectorMode("content");
          setSelectionLabel("已选嵌入内容");
        } else if (appState.activeTool?.type === "text" || selectedElements.some((element) => element.type === "text")) {
          setInspectorMode("text");
          setSelectionLabel(selectedElements.length ? `已选 ${selectedElements.length} 个文字对象` : "文字工具");
        } else if (selectedElements.length) {
          setInspectorMode("shapes");
          setSelectionLabel(`已选 ${selectedElements.length} 个图形`);
        } else {
          setSelectionLabel("当前分镜");
        }
      }
      const nextSnapshotKey = [
        elements.map((element) => `${element.id}:${element.version}:${element.isDeleted ? 1 : 0}`).join("|"),
        stableScrollX,
        stableScrollY,
        stableZoom?.value ?? stableZoom,
        appState.viewBackgroundColor,
      ].join(":");
      if (nextSnapshotKey !== snapshotKey.current) {
        snapshotKey.current = nextSnapshotKey;
        updateScene(scene.id, {
          snapshot: {
            elements,
            appState: {
              scrollX: stableScrollX,
              scrollY: stableScrollY,
              zoom: stableZoom,
              viewBackgroundColor: appState.viewBackgroundColor ?? theme.canvas,
            },
            files,
          },
        });
      }
      requestAnimationFrame(() => {
        captureVisibleBoard();
        drawFrameRef.current();
      });
    },
    [captureVisibleBoard, scene.id, theme.canvas, updateScene],
  );

  const handleExcalidrawReady = useCallback((api: any) => {
    excalidrawApiRef.current = api;
    setExcalidrawApi(api);
  }, []);

  const renderEmbeddable = useCallback((element: any) => {
    const descriptor = describeEmbed(element.link);
    if (!descriptor) return <div className="embed-error">链接格式无效</div>;
    if (descriptor.kind === "local-video") {
      return <LocalVideoEmbed mediaId={descriptor.source} />;
    }
    return <RemoteEmbed source={descriptor.source} label={descriptor.label} autoLoad={Boolean(screenCaptureStream)} />;
  }, [screenCaptureStream]);

  const insertEmbed = useCallback((rawLink: string) => {
    const link = rawLink.trim();
    const descriptor = describeEmbed(link);
    const api = excalidrawApiRef.current;
    if (!descriptor || !api) {
      setNotice(descriptor ? "白板还没有准备好，请稍后再试。" : "请输入有效的 http/https 网页或视频链接。");
      return;
    }
    const appState = api.getAppState();
    const center = viewportCoordsToSceneCoords({
      clientX: appState.offsetLeft + appState.width / 2,
      clientY: appState.offsetTop + appState.height / 2,
    }, appState);
    const element = makeEmbeddableElement(center.x - 320, center.y - 180, link);
    api.updateScene({
      elements: [...api.getSceneElements(), element],
      appState: { selectedElementIds: { [element.id]: true } },
      captureUpdate: "IMMEDIATELY",
    });
    setSelectedEmbed({ id: element.id, link });
    setInspectorMode("content");
    setSelectionLabel(descriptor.kind === "local-video" ? "已选本地视频" : "已选嵌入内容");
    setNotice(descriptor.kind === "local-video"
      ? "本地视频已放到白板中央，双击后可播放。"
      : "链接已放到白板中央，双击进入后点击加载。");
  }, []);

  const uploadLocalVideo = useCallback(async (file: File) => {
    if (!file.type.startsWith("video/")) {
      setNotice("请选择 MP4、WebM 或 MOV 视频文件。");
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setNotice("单个本地视频暂时限制为 500 MB。");
      return;
    }
    const playbackProbe = document.createElement("video");
    if (file.type && playbackProbe.canPlayType(file.type) === "") {
      setNotice("浏览器不支持这个视频编码。请转换为 H.264/AAC 的 MP4 或 WebM 后再上传。");
      return;
    }
    try {
      const media = await saveLocalVideo(file);
      insertEmbed(makeLocalVideoLink(media.id));
    } catch {
      setNotice("本地视频保存失败，可能是浏览器存储空间不足。");
    }
  }, [insertEmbed]);

  const enableWebCapture = useCallback(async () => {
    if (screenCaptureStream) return screenCaptureStream;
    setWebCapturePending(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: "browser",
          width: { ideal: 3840 },
          height: { ideal: 2160 },
          frameRate: { ideal: 30 },
        },
        audio: true,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "exclude",
      } as DisplayMediaStreamOptions);
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack?.getSettings().displaySurface !== "browser") {
        stream.getTracks().forEach((track) => track.stop());
        setNotice("请在 Chrome 分享窗口中选择“当前标签页”，这样才能准确裁剪录制范围。");
        return null;
      }
      videoTrack.addEventListener("ended", () => {
        setScreenCaptureStream(null);
        if (screenCaptureVideo.current) screenCaptureVideo.current.srcObject = null;
      }, { once: true });
      if (screenCaptureVideo.current) {
        screenCaptureVideo.current.srcObject = stream;
        await screenCaptureVideo.current.play();
      }
      setScreenCaptureStream(stream);
      setCaptureGuideVisible(true);
      setNotice(stream.getAudioTracks().length
        ? "网页捕获已开启，动态网页和在线视频画面、标签页声音都会进入录制。"
        : "网页捕获已开启；未共享标签页声音，在线视频将只有画面。 ");
      return stream;
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "NotAllowedError") {
        setNotice("没有开启网页捕获。含嵌入网页的分镜录制前需要共享当前标签页。");
      } else {
        setNotice("网页捕获启动失败，请确认使用桌面版 Chrome。");
      }
      return null;
    } finally {
      setWebCapturePending(false);
    }
  }, [screenCaptureStream]);

  const toggleWebCapture = useCallback(() => {
    if (!screenCaptureStream) {
      void enableWebCapture();
      return;
    }
    screenCaptureStream.getTracks().forEach((track) => track.stop());
    setScreenCaptureStream(null);
    if (screenCaptureVideo.current) screenCaptureVideo.current.srcObject = null;
    setNotice("已关闭网页捕获。");
  }, [enableWebCapture, screenCaptureStream]);

  const toggleCaptureGuide = useCallback(() => {
    setCaptureGuideVisible((visible) => !visible);
  }, []);

  const controlLocalVideo = useCallback((mediaId: string, action: "play" | "pause" | "restart") => {
    const video = Array.from(document.querySelectorAll<HTMLVideoElement>(".local-video-embed"))
      .find((candidate) => candidate.dataset.mediaId === mediaId);
    if (!video) {
      setNotice("视频仍在读取，请稍后再试。");
      return;
    }
    if (action === "pause") {
      video.pause();
      setNotice("视频已暂停。");
      return;
    }
    if (action === "restart") video.currentTime = 0;
    void video.play()
      .then(() => setNotice(action === "restart" ? "视频已从头播放。" : "视频正在播放。"))
      .catch(() => setNotice("视频无法播放，可能是编码不受 Chrome 支持。建议使用 H.264/AAC 的 MP4 或 WebM。"));
  }, []);

  const applyWhiteboardFont = useCallback((fontFamily: number) => {
    const api = excalidrawApiRef.current;
    if (!api) return;
    const selectedIds = api.getAppState().selectedElementIds ?? {};
    let changed = 0;
    const elements = api.getSceneElements().map((element: any) => {
      if (element.type !== "text" || !selectedIds[element.id]) return element;
      changed += 1;
      return newElementWith(element, { fontFamily: fontFamily as any });
    });
    api.updateScene({
      elements,
      appState: { currentItemFontFamily: fontFamily },
      captureUpdate: "IMMEDIATELY",
    });
    setSelectedTextFontFamily(fontFamily);
    const choice = WHITEBOARD_FONT_OPTIONS.find((font) => font.family === fontFamily);
    setNotice(changed
      ? `已把 ${changed} 个文字对象切换为${choice?.name ?? "所选字体"}。`
      : `新建文字将使用${choice?.name ?? "所选字体"}。`);
  }, []);

  const updateEmbedLink = useCallback((id: string, rawLink: string) => {
    const link = rawLink.trim();
    if (!validateEmbedLink(link)) {
      setNotice("链接无效，仅支持 http/https 网页或视频地址。");
      return;
    }
    const api = excalidrawApiRef.current;
    if (!api) return;
    const elements = api.getSceneElements().map((element: any) => element.id === id
      ? {
          ...element,
          link,
          version: element.version + 1,
          versionNonce: Math.floor(Math.random() * 2_147_483_647),
          updated: Date.now(),
        }
      : element);
    api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
    setSelectedEmbed({ id, link });
    setNotice("嵌入链接已更新。");
  }, []);

  const lockCaptureViewport = useCallback(() => {
    const appState = excalidrawApiRef.current?.getAppState();
    if (!appState) return;
    lockedViewportRef.current = {
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom,
    };
    captureLockedRef.current = true;
    setCaptureLocked(true);
    setCaptureGuideVisible(true);
  }, []);

  const toggleCaptureLock = useCallback(() => {
    if (captureLockedRef.current) {
      captureLockedRef.current = false;
      lockedViewportRef.current = null;
      setCaptureLocked(false);
      return;
    }
    lockCaptureViewport();
  }, [lockCaptureViewport]);

  const beginCaptureResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    if (recordingLocked) return;
    event.preventDefault();
    event.stopPropagation();
    const guide = event.currentTarget.closest<HTMLElement>(".capture-guide");
    const stage = event.currentTarget.closest<HTMLElement>(".stage-column");
    if (!guide || !stage) return;
    const guideRect = guide.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    captureResizeRef.current = {
      ratio: aspectRatio,
      centerX: guideRect.left + guideRect.width / 2,
      centerY: guideRect.top + guideRect.height / 2,
      stageWidth: stageRect.width,
      stageHeight: stageRect.height,
    };
  }, [aspectRatio, recordingLocked]);

  const applyCurrentTheme = useCallback((themeId: Scene["theme"]) => {
    if (!excalidrawApi) return;
    const nextTheme = getTheme(themeId);
    const elements = excalidrawApi.getSceneElements();
    const themed = applyThemeToElements(elements, themeId);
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
    setNotice(`已把「${nextTheme.name}」应用到当前分镜。`);
  }, [excalidrawApi, scene.id, updateScene]);

  const finishTake = useCallback(async () => {
    const take = await recorder.stop();
    try {
      await saveTake(take);
      setTakes(await loadTakes(scene.id));
      recorder.markSaved();
      setRecordingsOpen(true);
      setNotice("录制已保存，可在「录制文件」中播放或下载。");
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

  const removeTake = useCallback(async (take: Take) => {
    await deleteTake(take.id);
    setTakes(await loadTakes(scene.id));
  }, [scene.id]);

  const requestDevices = useCallback(() => {
    setCaptureGuideVisible(true);
    setStartAfterDevices(true);
    void recorder.requestDevices();
  }, [recorder.requestDevices]);

  const previewDevices = useCallback(() => {
    setCaptureGuideVisible(true);
    setStartAfterDevices(false);
    void recorder.requestDevices();
  }, [recorder.requestDevices]);

  const startTakeNow = useCallback(() => {
    setCaptureGuideVisible(true);
    lockCaptureViewport();
    if (scene.script) setTeleprompterOpen(true);
    void recorder.beginRecording();
  }, [lockCaptureViewport, recorder.beginRecording, scene.script]);

  const beginTake = useCallback(() => {
    const elements = excalidrawApiRef.current?.getSceneElements() ?? [];
    if (shouldRequestWebCapture("record", elements, Boolean(screenCaptureStream))) {
      setCaptureGuideVisible(true);
      setStartAfterWebCapture(true);
      setNotice("当前分镜含网页或在线视频，请在弹窗中选择“当前标签页”。授权后会自动开始录制。");
      void enableWebCapture().then((stream) => {
        if (!stream) setStartAfterWebCapture(false);
      });
      return;
    }
    startTakeNow();
  }, [enableWebCapture, screenCaptureStream, startTakeNow]);

  useEffect(() => {
    if (!startAfterWebCapture || !screenCaptureStream) return;
    setStartAfterWebCapture(false);
    const frame = requestAnimationFrame(startTakeNow);
    return () => cancelAnimationFrame(frame);
  }, [screenCaptureStream, startAfterWebCapture, startTakeNow]);

  useEffect(() => {
    if (!startAfterDevices || !recorder.mediaStream || recorder.status !== "preview") return;
    setStartAfterDevices(false);
    const frame = requestAnimationFrame(beginTake);
    return () => cancelAnimationFrame(frame);
  }, [beginTake, recorder.mediaStream, recorder.status, startAfterDevices]);

  const syncInspectorFromCanvas = useCallback(() => {
    window.setTimeout(() => {
      if (!excalidrawApi) return;
      const appState = excalidrawApi.getAppState();
      const selectedIds = appState.selectedElementIds ?? {};
      const selectedElements = excalidrawApi
        .getSceneElements()
        .filter((element: any) => selectedIds[element.id]);
      const embed = selectedElements.find((element: any) => element.type === "embeddable" && element.link);
      const selectedText = selectedElements.find((element: any) => element.type === "text");
      const nextTextFontFamily = selectedText?.fontFamily
        ?? (appState.activeTool?.type === "text" ? appState.currentItemFontFamily : null);
      if (nextTextFontFamily != null) setSelectedTextFontFamily(nextTextFontFamily);
      if (embed) {
        setRightPanelOpen(true);
        setInspectorMode("content");
        setSelectedEmbed({ id: embed.id, link: embed.link });
        setSelectionLabel("已选嵌入内容");
      } else if (appState.activeTool?.type === "text" || selectedElements.some((element: any) => element.type === "text")) {
        setRightPanelOpen(true);
        setInspectorMode("text");
        setSelectionLabel(selectedElements.length ? `已选 ${selectedElements.length} 个文字对象` : "文字工具");
      } else if (selectedElements.length) {
        setRightPanelOpen(true);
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
        else if (recorder.status === "idle" || recorder.status === "error") requestDevices();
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
  }, [beginTake, finishTake, recorder, requestDevices]);

  return (
    <>
      <div className="small-screen">
        <strong>请在桌面 Chrome 中打开</strong>
        <span>白板拍摄工作台需要至少 1180px 的窗口宽度。</span>
      </div>
      <main className={`app ${recordingLocked ? "is-recording" : ""} ${screenCaptureStream ? "screen-capture-active" : ""}`}>
        <header className="topbar">
          <div className="topbar-start">
            <div className="brand">
              <span className="brand-mark" aria-hidden="true"><span>1</span></span>
              <strong>TAKE ONE</strong>
            </div>
            <button
              type="button"
              className={`panel-toggle ${leftPanelOpen ? "active" : ""}`}
              aria-pressed={leftPanelOpen}
              onClick={() => setLeftPanelOpen((open) => !open)}
            >
              <span className="panel-toggle-icon left" aria-hidden="true" /> 项目
            </button>
          </div>
          <div className="save-state"><span /> 已自动保存到本地</div>
          <div className="top-controls">
            <button
              className={`top-action ${screenCaptureStream ? "active" : ""}`}
              onClick={toggleWebCapture}
              disabled={recordingLocked || webCapturePending}
              title="让嵌入网页和在线视频进入录制画面"
            >
              {webCapturePending ? "… 等待选择标签页" : screenCaptureStream ? "● 网页捕获中" : "▣ 捕获网页"}
            </button>
            <button className={`top-action recordings-action ${recordingsOpen ? "active" : ""}`} onClick={() => setRecordingsOpen(true)}>
              ▶ 录制文件 {takes.length > 0 && <b>{takes.length}</b>}
            </button>
            <button className={`top-action ${captureGuideVisible ? "active" : ""}`} onClick={toggleCaptureGuide}>
              ▣ 录制范围
            </button>
            <button className={`top-action ${teleprompterOpen ? "active" : ""}`} onClick={() => setTeleprompterOpen((value) => !value)}>
              ☷ 提词器
            </button>
            <button
              type="button"
              className={`panel-toggle ${rightPanelOpen ? "active" : ""}`}
              aria-pressed={rightPanelOpen}
              onClick={() => setRightPanelOpen((open) => !open)}
            >
              属性 <span className="panel-toggle-icon right" aria-hidden="true" />
            </button>
            <div className="ratio-control" aria-label="视频比例">
              {(["16:9", "3:4", "9:16"] as AspectRatio[]).map((ratio) => (
                <button key={ratio} className={aspectRatio === ratio ? "active" : ""} onClick={() => setAspectRatio(ratio)} disabled={recordingLocked || captureLocked}>{ratio}</button>
              ))}
            </div>
          </div>
        </header>
        <div className={`workspace ${leftPanelOpen ? "" : "left-collapsed"} ${rightPanelOpen ? "" : "right-collapsed"}`}>
          <SceneSidebar
            projects={projects}
            activeProjectId={activeProjectId}
            scenes={activeScenes}
            activeId={activeId}
            locked={recordingLocked}
            onClose={() => setLeftPanelOpen(false)}
          />
          <section className="stage-column" onPointerDownCapture={syncInspectorFromCanvas}>
            <div className="infinite-canvas">
              <WhiteboardCanvas
                sceneId={scene.id}
                initialData={scene.snapshot}
                onReady={handleExcalidrawReady}
                onChange={exportBoard}
                renderEmbeddable={renderEmbeddable}
                colorTheme={getExcalidrawUiTheme(scene.theme)}
              />
            </div>
            {mediaPopoverOpen && (
              <div ref={mediaPopoverRef}>
                <MediaPopover
                  onClose={() => setMediaPopoverOpen(false)}
                  onInsertEmbed={insertEmbed}
                  onUploadVideo={(file) => void uploadLocalVideo(file)}
                />
              </div>
            )}
            <div
              className={`capture-guide ratio-${aspectRatio.replace(":", "-")} ${captureGuideVisible ? "visible" : ""}`}
              aria-hidden={!captureGuideVisible}
              style={aspectRatio === "16:9"
                ? { width: `${captureSizes[aspectRatio]}%` }
                : { height: `${captureSizes[aspectRatio]}%` }}
            >
              <canvas
                ref={outputCanvas}
                className="capture-output-canvas"
                aria-label="录制画面"
              />
              <EmbedPreviewOverlay
                visible={captureGuideVisible}
                screenCaptureActive={Boolean(screenCaptureStream)}
                dark={scene.theme === "chalk"}
              />
              <span className="capture-guide-label">录制区域 · {aspectRatio}</span>
              <div className="capture-guide-controls">
                <button
                  className={`capture-lock-toggle ${captureLocked ? "active" : ""}`}
                  onClick={toggleCaptureLock}
                  disabled={recordingLocked}
                >
                  {captureLocked ? "🔒 构图已锁定" : "锁定构图"}
                </button>
                <div className="camera-settings-container" ref={cameraSettingsRef}>
                  <button
                    className={`camera-settings-toggle ${cameraSettingsOpen ? "active" : ""}`}
                    onClick={() => {
                      setCameraSettingsOpen((value) => !value);
                      setMediaPopoverOpen(false);
                      setFontPickerOpen(false);
                    }}
                  >
                    头像设置
                  </button>
                  {cameraSettingsOpen && (
                    <div className="camera-settings-popover">
                    {!recorder.mediaStream && (
                      <button
                        type="button"
                        className="camera-preview-setting"
                        onClick={previewDevices}
                        disabled={recorder.status === "requesting_permissions"}
                      >
                        {recorder.status === "requesting_permissions" ? "正在连接摄像头…" : "开启摄像头预览"}
                      </button>
                    )}
                    <div className="camera-quality-readout" aria-live="polite">
                      <span>实际采集</span>
                      <b>{formatCameraCapture(cameraCaptureSettings)}</b>
                      <small>
                        4K 输出 · {Math.round((recorder.encodingVideoBitsPerSecond || HIGH_QUALITY_VIDEO_BITS_PER_SECOND) / 1_000_000)} Mbps
                        {recorder.encodingVideoBitsPerSecond ? " 实际编码" : " 目标码率"}
                      </small>
                    </div>
                    <label>
                      <span>头像尺寸 <b>{cameraScale}%</b></span>
                      <input
                        aria-label="头像尺寸"
                        type="range"
                        min="14"
                        max="44"
                        value={cameraScale}
                        onChange={(event) => setCameraScale(Number(event.target.value))}
                      />
                    </label>
                    <label>
                      <span>边框粗细 <b>{cameraBorderWidth}px</b></span>
                      <input
                        aria-label="头像边框粗细"
                        type="range"
                        min="0"
                        max="24"
                        value={cameraBorderWidth}
                        onChange={(event) => setCameraBorderWidth(Number(event.target.value))}
                      />
                    </label>
                    <div className="camera-position-setting">
                      <span>头像位置 <b>X {cameraPosition.x.toFixed(1)} · Y {cameraPosition.y.toFixed(1)}</b></span>
                      <div className="camera-position-presets">
                        {CAMERA_POSITION_PRESETS.map((preset) => (
                          <button
                            type="button"
                            key={preset.label}
                            disabled={cameraPositionLocked}
                            onClick={() => moveCameraToCorner(preset.corner)}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <div className="camera-coordinate-controls">
                        <RangeNumberField
                          label="水平 X（%）"
                          inputLabel="头像水平位置"
                          min={0}
                          max={100}
                          step={0.5}
                          value={Number(cameraPosition.x.toFixed(1))}
                          disabled={cameraPositionLocked}
                          onChange={(value) => setCameraPosition((current) =>
                            clampCameraPosition({ ...current, x: value }))}
                        />
                        <RangeNumberField
                          label="垂直 Y（%）"
                          inputLabel="头像垂直位置"
                          min={0}
                          max={100}
                          step={0.5}
                          value={Number(cameraPosition.y.toFixed(1))}
                          disabled={cameraPositionLocked}
                          onChange={(value) => setCameraPosition((current) =>
                            clampCameraPosition({ ...current, y: value }))}
                        />
                      </div>
                      <button
                        type="button"
                        className={`camera-position-lock ${cameraPositionLocked ? "active" : ""}`}
                        aria-pressed={cameraPositionLocked}
                        onClick={() => setCameraPositionLocked((locked) => !locked)}
                      >
                        {cameraPositionLocked ? "🔒 头像位置已锁定" : "锁定头像位置"}
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`camera-mirror-setting ${cameraMirrored ? "active" : ""}`}
                      aria-label="镜像摄像头"
                      aria-pressed={cameraMirrored}
                      onClick={() => setCameraMirrored((value) => !value)}
                    >
                      <span>镜像画面</span>
                      <b>{cameraMirrored ? "已开启" : "已关闭"}</b>
                    </button>
                    </div>
                  )}
                </div>
              </div>
              <button
                className="capture-resize-handle"
                aria-label="拖动调整录制区域大小"
                title="拖动调整大小，双击恢复默认"
                onPointerDown={beginCaptureResize}
                onDoubleClick={() => setCaptureSizes((current) => ({
                  ...current,
                  [aspectRatio]: DEFAULT_CAPTURE_SIZES[aspectRatio],
                }))}
                disabled={recordingLocked}
              />
              <video
                ref={cameraVideo}
                className={`camera-source-video ${cameraMirrored ? "mirrored" : ""}`}
                style={{
                  width: `${aspectRatio === "16:9" ? cameraScale * 9 / 16 : cameraScale}%`,
                  borderWidth: cameraBorderWidth,
                  "--camera-x": `${cameraPosition.x}%`,
                  "--camera-y": `${cameraPosition.y}%`,
                } as React.CSSProperties}
                autoPlay
                muted
                playsInline
              />
              {recorder.mediaStream && !recordingLocked && !cameraPositionLocked && (
                <button
                  type="button"
                  className="camera-position-handle"
                  aria-label="拖动调整摄像头位置"
                  title="拖动调整摄像头位置"
                  style={{
                    width: `${aspectRatio === "16:9" ? cameraScale * 9 / 16 : cameraScale}%`,
                    left: `${cameraPosition.x}%`,
                    top: `${cameraPosition.y}%`,
                  }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const guide = event.currentTarget.closest<HTMLElement>(".capture-guide");
                    if (!guide) return;
                    const guideRect = guide.getBoundingClientRect();
                    cameraPositionDragRef.current = guideRect;
                    moveCameraToPointer(event.clientX, event.clientY, guideRect);
                  }}
                >
                  <span>拖动</span>
                </button>
              )}
              {recorder.countdown > 0 && <div className="countdown">{recorder.countdown}</div>}
              {recorder.status === "paused" && <div className="paused-badge">PAUSED</div>}
            </div>
            <video ref={screenCaptureVideo} className="screen-capture-source" autoPlay muted playsInline />
            <div className="canvas-status">
              <span className="live-dot" />
              无限白板
              <small>{captureLocked ? "构图已锁定 · 仍可编辑框内内容" : "滚轮缩放 · 空格拖动画布"}</small>
            </div>
            <div className="record-dock">
              <div className="timer"><span className={recorder.status === "recording" ? "recording" : ""} /> {formatTime(recorder.elapsedMs)}</div>
              {!recorder.mediaStream ? (
                <>
                  <button
                    className="preview-camera"
                    onClick={previewDevices}
                    disabled={recorder.status === "requesting_permissions"}
                    title="只预览摄像头，不会开始录制"
                  >
                    ◉ 测试摄像头
                  </button>
                  <button
                    className="record"
                    onClick={requestDevices}
                    disabled={recorder.status === "requesting_permissions"}
                    title="首次使用会请求摄像头与麦克风权限"
                  >
                    <span /> {recorder.status === "requesting_permissions" ? "正在连接设备…" : "开始录制"}
                  </button>
                </>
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
            selectedEmbed={selectedEmbed}
            onUpdateEmbed={updateEmbedLink}
            onControlVideo={controlLocalVideo}
            onClose={() => setRightPanelOpen(false)}
          />
        </div>
        {teleprompterOpen && <TeleprompterWindow script={scene.script} onClose={() => setTeleprompterOpen(false)} />}
        {recordingsOpen && (
          <RecordingsModal
            takes={takes}
            onClose={() => setRecordingsOpen(false)}
            onDownload={downloadTake}
            onDelete={removeTake}
          />
        )}
        {fontPanelHost && inspectorMode === "text" && createPortal(
          <div className="canvas-font-fieldset" ref={fontPickerRef}>
            <span className="canvas-font-label">字体</span>
            <button
              type="button"
              className="canvas-font-trigger"
              aria-haspopup="listbox"
              aria-expanded={fontPickerOpen}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setFontMenuPosition({ left: rect.left, top: rect.bottom + 6, width: rect.width });
                setFontPickerOpen((open) => !open);
                setCameraSettingsOpen(false);
                setMediaPopoverOpen(false);
              }}
            >
              {(() => {
                const current = WHITEBOARD_FONT_OPTIONS.find((font) => font.family === selectedTextFontFamily);
                return (
                  <>
                    <span className="canvas-font-trigger-name">{current?.name ?? "选择字体"}</span>
                    <span
                      className="canvas-font-trigger-preview"
                      style={{ fontFamily: current?.previewFamily }}
                    >字体 Aa</span>
                    <span className="canvas-font-chevron" aria-hidden="true">⌄</span>
                  </>
                );
              })()}
            </button>
            {fontPickerOpen && (
              <div
                className="canvas-font-menu"
                role="listbox"
                aria-label="网站字体"
                style={{ left: fontMenuPosition.left, top: fontMenuPosition.top, width: fontMenuPosition.width }}
              >
                {(["中文", "English"] as const).map((language) => (
                  <div className="canvas-font-group" key={language}>
                    <span className="canvas-font-group-label">{language}</span>
                    {WHITEBOARD_FONT_OPTIONS.filter((font) => font.language === language).map((font) => (
                      <button
                        key={font.id}
                        type="button"
                        role="option"
                        aria-selected={selectedTextFontFamily === font.family}
                        className={selectedTextFontFamily === font.family ? "active" : ""}
                        onClick={() => applyWhiteboardFont(font.family)}
                      >
                        <span className="canvas-font-option-name">{font.name}</span>
                        <span
                          className="canvas-font-option-preview"
                          style={{ fontFamily: font.previewFamily }}
                        >字体 Aa</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>,
          fontPanelHost,
        )}
      </main>
    </>
  );
}
