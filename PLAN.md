# Whiteboard Studio MVP Implementation Plan

Status: DRAFT
Date: 2026-07-29

## Outcome

构建一个本地优先的 React 桌面浏览器应用。用户可以按分镜准备 Excalidraw 白板和口播稿，选择中英文字体组合与黑白图形主题，使用摄像头和麦克风录制当前分镜，并将每次 Take 保存到本地和下载。

## Premises Requiring Confirmation

1. MVP 只保证 Chrome 桌面版的完整拍摄流程，Safari 和 Firefox 只做能力检测与降级提示。
2. MVP 以逐分镜录制和下载为完成标准，不做自动拼接整条视频。
3. 视频默认稳定导出格式为 WebM；只有浏览器原生编码和封装能力可用时才显示 MP4。
4. 所有项目与录制数据只保存在当前浏览器本地，不提供账户和云同步。
5. 第一版字体和图形主题使用已确定的三组字体、四套黑白主题，不加入彩色主题和字体上传。

## Architecture

```text
AppShell
├── ProjectStore (Zustand)
│   └── IndexedDBRepository
├── SceneSidebar
├── StudioStage
│   ├── ExcalidrawAdapter
│   ├── RecordingFrame
│   └── CameraBubble
├── InspectorPanel
│   ├── ScriptEditor
│   ├── TypographyPanel
│   └── ShapeThemePanel
├── TeleprompterOverlay
├── RecordingControls
└── RecordingEngine
    ├── MediaDeviceManager
    ├── CompositeCanvasRenderer
    ├── MediaRecorderEncoder
    └── TakeRepository
```

## State Model

```text
RecordingState =
  idle
  → requesting_permissions
  → preview
  → countdown
  → recording
  ↔ paused
  → finalizing
  → completed
  → error
```

The state transition layer is explicit and rejects invalid transitions.

## Data Model

- `Project`: id, name, sceneOrder, activeSceneId, createdAt, updatedAt, settings.
- `Scene`: id, title, script, canvasSnapshot, typography, shapeTheme, cameraPlacement, takes.
- `CanvasSnapshot`: elements, appState subset, files.
- `TypographySettings`: titleCjk, titleLatin, bodyCjk, bodyLatin.
- `ShapeTheme`: id and Excalidraw style tokens.
- `Take`: id, sceneId, createdAt, durationMs, mimeType, sizeBytes, blobKey, status.
- `RecordingPreset`: aspectRatio, width, height, fps.

## Implementation Units

### 1. Foundation

- Vite + React + TypeScript.
- Excalidraw integration.
- Zustand store with explicit actions.
- IndexedDB via Dexie.
- Error boundary and browser capability report.

### 2. Project and Scenes

- Default project creation.
- Add, rename, reorder and delete scenes.
- Autosave canvas and script with debouncing.
- Restore last active project on reload.
- Guard scene switching while recording.

### 3. Typography

- Self-host six approved font families and their license files.
- Register composite CJK/Latin families for mixed text.
- Expose four role-based selectors.
- Apply to selection, current scene or all scenes.
- Preserve element editability and remeasure text after font load.

### 4. Shape Themes

- Store theme tokens separately from typography.
- Apply tokens to selected elements, current scene or all scenes.
- Set defaults for new elements.
- Use Excalidraw history capture so changes can be undone.
- Preview all four monochrome themes before applying.

### 5. Media Devices

- Enumerate cameras and microphones after permission.
- Select devices and persist device IDs when still available.
- Render mirrored circular camera preview.
- Show microphone level through Web Audio analyser.
- Provide actionable permission and device-loss errors.

### 6. Composite Recording

- Create a fixed-resolution offscreen recording canvas.
- Draw background, whiteboard, camera bubble and optional title every frame.
- Keep editor chrome and teleprompter outside the compositor.
- Capture canvas stream at 30fps and combine with microphone audio.
- Use MediaRecorder with runtime MIME probing.

### 7. Recording Workflow

- Preview and 3-second countdown.
- Start, pause, resume, stop and cancel.
- Duration excludes paused time.
- Protect against scene switching, refresh and duplicate starts.
- Finalize blob, persist Take metadata and offer download.

### 8. Take Management

- List Takes per scene.
- Preview, download and delete.
- Warn about browser storage usage.
- A failed video save must not corrupt the scene project.

### 9. Tests and QA

- Unit tests for recording state transitions, presets, theme transforms and store reducers.
- IndexedDB repository integration tests.
- Component tests for permission errors and recording controls.
- Browser QA for 16:9, 3:4 and 9:16.
- Manual real-device checklist for camera, microphone, pause/resume and 10-minute recording.

## Error and Rescue Registry

| Error | Detection | User message | Rescue |
|---|---|---|---|
| Camera permission denied | `NotAllowedError` | 摄像头未授权，说明浏览器设置入口 | Continue without camera or retry |
| Microphone permission denied | `NotAllowedError` | 麦克风未授权，视频将没有声音 | Retry or record silent |
| Device disconnected | track `ended` | 当前设备已断开 | Return to preview and reselect |
| Unsupported MIME | `MediaRecorder.isTypeSupported` | 当前浏览器不支持目标格式 | Select supported WebM |
| IndexedDB quota exceeded | quota error | 本地空间不足 | Download/delete Takes; keep scene |
| Canvas export tainted | draw/capture error | 某图片不允许录制 | Identify/remove unsafe asset |
| Font load failed | `document.fonts` rejection | 字体未加载，已使用安全回退 | Retry or use fallback |
| Recording interrupted | visibility/track events | 录制已中断，保留可恢复信息 | Finalize available chunks |

## Failure Modes

| Failure mode | Severity | Mitigation |
|---|---|---|
| Long recording consumes excessive memory | High | Warn at thresholds, chunk data, show size |
| Canvas and audio clocks drift | High | Single MediaRecorder clock, manual 10-minute QA |
| Excalidraw internal canvas changes | High | Isolate access in adapter and use supported exports |
| Mixed fonts change text dimensions | Medium | Wait for fonts, remeasure, regression tests |
| Theme conversion destroys custom styling | Medium | Scope preview, undo capture, apply only defined tokens |
| Refresh during recording loses current Take | Medium | beforeunload warning and chunk-aware finalization |

## Test Diagram

```text
Create project ──unit/store──> persisted project ──integration──> reload restore
Scene CRUD ──────component───> active scene isolation ──────────> independent Takes
Font pairing ────unit────────> composite family ──visual QA────> mixed CJK/Latin
Theme switch ────unit────────> token transform ──component─────> undo/scope
Permissions ─────component───> preview/error/retry
Countdown ───────state test──> recording ──browser QA──────────> playable Blob
Pause/resume ────state test──> duration/chunks ──manual QA─────> no blank gap
Stop/finalize ───integration─> IndexedDB Take ────────────────> download
```

## NOT in Scope

- Multi-scene concatenation.
- Timeline trimming.
- Cloud storage or accounts.
- AI script generation, transcription or auto-layout.
- User-provided font uploads.
- Color themes.

## Acceptance Checklist

- `npm run build`, `npm run lint`, and `npm test` succeed.
- A project with at least three scenes survives reload.
- Each approved font appears in the selector and mixed CJK/Latin preview.
- Four monochrome themes can be previewed, applied and undone.
- Camera and microphone errors include retry paths.
- All three aspect ratios produce playable recordings.
- Teleprompter and app panels never appear in the output canvas.
- Pausing stops the visible timer and resuming continues the same Take.
- Replacing one scene's Take leaves all other scenes unchanged.

## Decision Audit Trail

| # | Phase | Decision | Classification | Principle | Rationale | Rejected |
|---|---|---|---|---|---|---|
| 1 | Intake | Local-first single-user MVP | Mechanical | Explicit over clever | Matches the user's stated personal workflow | Accounts and cloud sync |
| 2 | Intake | Separate typography and shape themes | Mechanical | DRY | Enables free pairing without duplicating theme definitions | Fixed font-theme bundles |
| 3 | Intake | Chrome-first with capability degradation | Taste | Pragmatic | Media support is testable and stable enough for MVP | Equal support for all browsers |
| 4 | Intake | MediaRecorder baseline | Taste | Explicit over clever | Avoids premature WebCodecs muxing complexity | Mandatory MP4 everywhere |

