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
const evaluate = async (expression) => {
  const response = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.result.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.exception?.description ?? "Browser evaluation failed");
  }
  return response.result.result.value;
};

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1920,
  height: 1080,
  deviceScaleFactor: 1,
  mobile: false,
});
await send("Page.reload", { ignoreCache: true });
await new Promise((resolve) => setTimeout(resolve, 3000));

const result = await evaluate(`(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clickText = (text) => {
    const buttons = [...document.querySelectorAll("button")];
    const button = buttons.find((candidate) => candidate.textContent.trim() === text) ??
      buttons.find((candidate) => candidate.textContent.includes(text));
    if (!button) throw new Error("Button not found: " + text);
    button.click();
  };
  const clickFont = (name) => {
    const button = document.querySelector('[aria-label="中文字体：' + name + '"]');
    if (!button) throw new Error("Font button not found: " + name);
    button.click();
  };
  const selectedFont = () =>
    document.querySelector('.font-choice-grid [aria-pressed="true"]')?.getAttribute("data-font-id");
  const setTextarea = (label, value) => {
    const textarea = document.querySelector('textarea[aria-label="' + label + '"]');
    if (!textarea) throw new Error("Textarea not found: " + label);
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const canvasHash = () => {
    const canvas = document.querySelector(".capture-output-canvas");
    const data = canvas.toDataURL("image/png");
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 1) {
      hash ^= data.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  };

  clickText("内容");
  await sleep(100);
  setTextarea("成片标题", "把复杂的事，讲清楚");
  setTextarea("成片正文", "字体切换测试 / Font switching test");
  await sleep(300);
  clickText("文字");
  await sleep(100);
  clickText("标题");
  clickFont("霞鹜漫黑");
  await document.fonts.ready;
  await sleep(900);
  const title = { selected: selectedFont(), hash: canvasHash() };

  clickText("正文");
  await sleep(100);
  clickFont("霞鹜文楷");
  await document.fonts.ready;
  await sleep(900);
  const bodyBefore = { selected: selectedFont(), hash: canvasHash() };

  clickFont("得意黑");
  await document.fonts.ready;
  await sleep(900);
  const body = { selected: selectedFont(), hash: canvasHash() };

  clickText("标题");
  await sleep(100);
  const titleAfterBodyChange = selectedFont();
  const summary = document.querySelector(".font-selection-summary")?.textContent.trim();

  return {
    title,
    bodyBefore,
    body,
    titleAfterBodyChange,
    summary,
    independent: title.selected === "lxgw-marker" &&
      body.selected === "smiley" &&
      titleAfterBodyChange === "lxgw-marker",
    canvasChanged: bodyBefore.hash !== body.hash,
  };
})()`);

const screenshot = await send("Page.captureScreenshot", {
  format: "png",
  captureBeyondViewport: false,
});
const { writeFile } = await import("node:fs/promises");
await writeFile(
  new URL("../qa-font-switch.png", import.meta.url),
  Buffer.from(screenshot.result.data, "base64"),
);

console.log(JSON.stringify(result));
if (!result.independent || !result.canvasChanged) {
  throw new Error(`Font switching smoke test failed: ${JSON.stringify(result)}`);
}
socket.close();
