# Whiteboard Studio

个人用、本地优先的白板视频拍摄工作台。核心体验参考 Excalicord，但增加了分镜、多 Take、独立字体搭配与一键图形风格。

## 当前 MVP

- Excalidraw 白板，分镜可新增、重排、删除并自动保存到 IndexedDB。
- 霞鹜文楷 / 霞鹜漫黑 / 得意黑与 Architects Daughter / Permanent Marker / Oswald 自由搭配。
- 工程草图、粗笔马克、商业白板、黑板粉笔四套黑白风格。
- 摄像头圆形画中画、麦克风、3 秒倒数、暂停和继续。
- 16:9、3:4、9:16 固定画幅合成录制。
- 每个分镜可保留多个 Take，并按顺序命名下载。
- 提词器位于拍摄舞台外，不进入成片。

## 运行

需要桌面版 Chrome 和 Node.js。

```bash
npm install
npm run dev
```

打开终端显示的本地地址，允许摄像头和麦克风权限。

## 验证

```bash
npm run lint
npm test
npm run build
```

真实拍摄仍需在 Chrome 中人工验证摄像头、麦克风、暂停/继续和长录制。视频默认使用浏览器支持的 WebM；仅当 Chrome 原生报告支持时使用 MP4。
