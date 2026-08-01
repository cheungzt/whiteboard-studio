export const LOCAL_VIDEO_SCHEME = "whiteboard-video://";

export type EmbedKind = "local-video" | "youtube" | "bilibili" | "vimeo" | "webpage";

export type EmbedDescriptor = {
  kind: EmbedKind;
  source: string;
  label: string;
};

export const makeLocalVideoLink = (id: string) => `${LOCAL_VIDEO_SCHEME}${id}`;

export const getLocalVideoId = (link: string | null | undefined) => {
  if (!link?.startsWith(LOCAL_VIDEO_SCHEME)) return null;
  const id = link.slice(LOCAL_VIDEO_SCHEME.length).trim();
  return id || null;
};

const youtubeId = (url: URL) => {
  if (url.hostname === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] ?? null;
  if (url.hostname.endsWith("youtube.com")) {
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const parts = url.pathname.split("/").filter(Boolean);
    if (["embed", "shorts", "live"].includes(parts[0])) return parts[1] ?? null;
  }
  return null;
};

export function describeEmbed(link: string | null | undefined): EmbedDescriptor | null {
  const localId = getLocalVideoId(link);
  if (localId) {
    return { kind: "local-video", source: localId, label: "本地视频" };
  }
  if (!link) return null;

  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;

  const videoId = youtubeId(url);
  if (videoId && /^[\w-]{6,}$/.test(videoId)) {
    return {
      kind: "youtube",
      source: `https://www.youtube-nocookie.com/embed/${videoId}`,
      label: "YouTube 视频",
    };
  }

  if (url.hostname.endsWith("bilibili.com")) {
    const bvid = url.pathname.match(/\/video\/(BV[\w]+)/i)?.[1];
    if (bvid) {
      return {
        kind: "bilibili",
        source: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&autoplay=0`,
        label: "哔哩哔哩视频",
      };
    }
  }

  if (url.hostname === "vimeo.com" || url.hostname.endsWith(".vimeo.com")) {
    const id = url.pathname.split("/").filter(Boolean).find((part) => /^\d+$/.test(part));
    if (id) {
      return {
        kind: "vimeo",
        source: `https://player.vimeo.com/video/${id}`,
        label: "Vimeo 视频",
      };
    }
  }

  return { kind: "webpage", source: url.toString(), label: url.hostname };
}

export const validateEmbedLink = (link: string) => describeEmbed(link) !== null;

export const needsWebCapture = (
  elements: readonly { type?: string; link?: string | null }[],
  hasWebCapture: boolean,
) => !hasWebCapture && elements.some((element) =>
  element.type === "embeddable" && Boolean(element.link) && !getLocalVideoId(element.link),
);

export const shouldRequestWebCapture = (
  action: "preview" | "record",
  elements: readonly { type?: string; link?: string | null }[],
  hasWebCapture: boolean,
) => action === "record" && needsWebCapture(elements, hasWebCapture);
