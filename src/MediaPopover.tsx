import { useRef, useState } from "react";

export function MediaPopover({
  onClose,
  onInsertEmbed,
  onUploadVideo,
}: {
  onClose: () => void;
  onInsertEmbed: (link: string) => void;
  onUploadVideo: (file: File) => void;
}) {
  const [url, setUrl] = useState("");
  const videoInput = useRef<HTMLInputElement>(null);
  const insert = () => {
    if (!url.trim()) return;
    onInsertEmbed(url);
    setUrl("");
    onClose();
  };

  return (
    <section className="media-popover" aria-label="嵌入网页或视频">
      <header>
        <div><strong>嵌入网页或视频</strong><span>一个入口，放入所有可播放内容</span></div>
        <button type="button" onClick={onClose} aria-label="关闭嵌入面板">×</button>
      </header>
      <label>
        <span>网页 / 在线视频链接</span>
        <div className="media-url-row">
          <input
            autoFocus
            value={url}
            placeholder="https://…"
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") insert(); }}
          />
          <button type="button" onClick={insert} disabled={!url.trim()}>插入</button>
        </div>
      </label>
      <div className="media-separator"><span>或</span></div>
      <button type="button" className="upload-video-button" onClick={() => videoInput.current?.click()}>
        <span aria-hidden="true">＋</span>
        <span><strong>上传本地视频</strong><small>MP4、WebM、MOV</small></span>
      </button>
      <input
        ref={videoInput}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/x-m4v"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onUploadVideo(file);
            onClose();
          }
          event.target.value = "";
        }}
      />
      <p>远程内容会按需加载；录制时按提示共享当前标签页。</p>
    </section>
  );
}
