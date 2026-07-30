const cdpPort = process.env.CDP_PORT ?? "9223";
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:5173";
const pages = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((response) => response.json());
const page = pages.find((candidate) => candidate.type === "page" && candidate.url.startsWith(appUrl));
if (!page) throw new Error("Local page not found");

const socket = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();

socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
};

await new Promise((resolve) => (socket.onopen = resolve));
const send = (method, params = {}) =>
  new Promise((resolve) => {
    id += 1;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1920,
  height: 1080,
  deviceScaleFactor: 1,
  mobile: false,
});
await send("Page.reload", { ignoreCache: true });
await new Promise((resolve) => setTimeout(resolve, 3500));

const result = await send("Runtime.evaluate", {
  expression: `(async () => {
    const families = [
      "LXGW WenKai",
      "LXGW Marker Gothic",
      "Smiley Sans",
      "Architects Daughter",
      "Permanent Marker",
      "Oswald",
      "Excalifont",
      "Nunito",
      "Comic Shanns",
      "Lilita One",
    ];
    await document.fonts.ready;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const sample = "字体切换 ABC 123";
    const cjkSample = "字体切换测试";
    const glyphHash = (family) => {
      const glyphCanvas = document.createElement("canvas");
      glyphCanvas.width = 420;
      glyphCanvas.height = 80;
      const glyphContext = glyphCanvas.getContext("2d");
      glyphContext.font = \`32px "\${family}", monospace\`;
      glyphContext.fillText(cjkSample, 4, 48);
      const pixels = glyphContext.getImageData(0, 0, glyphCanvas.width, glyphCanvas.height).data;
      let hash = 2166136261;
      for (let index = 0; index < pixels.length; index += 1) {
        hash ^= pixels[index];
        hash = Math.imul(hash, 16777619);
      }
      return (hash >>> 0).toString(16);
    };
    return JSON.stringify({
      status: document.fonts.status,
      fonts: await Promise.all(families.map(async (family) => {
        try {
          const loaded = await document.fonts.load(\`32px "\${family}"\`, sample);
          ctx.font = \`32px "\${family}", monospace\`;
          const width = Number(ctx.measureText(sample).width.toFixed(2));
          const cjkWidth = Number(ctx.measureText(cjkSample).width.toFixed(2));
          return {
            family,
            check: document.fonts.check(\`32px "\${family}"\`, sample),
            loaded: loaded.length,
            width,
            cjkWidth,
            cjkHash: glyphHash(family),
          };
        } catch (error) {
          return {
            family,
            check: false,
            loaded: 0,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      })),
    });
  })()`,
  awaitPromise: true,
  returnByValue: true,
});

if (result.result.exceptionDetails) {
  throw new Error(result.result.exceptionDetails.exception?.description ?? "Font inspection failed");
}

const report = JSON.parse(result.result.result.value);
const whiteboardFamilies = ["Excalifont", "Nunito", "Comic Shanns", "Lilita One"];
const whiteboardFonts = report.fonts.filter((font) => whiteboardFamilies.includes(font.family));
const byFamily = Object.fromEntries(report.fonts.map((font) => [font.family, font]));
const matches = (left, right) =>
  byFamily[left].cjkHash === byFamily[right].cjkHash;

console.log(JSON.stringify(report));
if (
  whiteboardFonts.some((font) => !font.check || font.loaded < 1) ||
  !matches("Nunito", "LXGW Marker Gothic") ||
  !matches("Comic Shanns", "Smiley Sans") ||
  !matches("Lilita One", "LXGW WenKai")
) {
  throw new Error(`Whiteboard CJK font aliases did not load distinctly: ${JSON.stringify(whiteboardFonts)}`);
}
socket.close();
