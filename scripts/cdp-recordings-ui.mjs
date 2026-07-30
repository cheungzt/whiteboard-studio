const cdpPort = process.env.CDP_PORT ?? "9223";
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:5173";
const pages = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((response) => response.json());
const page = pages.find((candidate) => candidate.type === "page" && candidate.url.startsWith(appUrl));
if (!page) throw new Error("Local page not found");

const socket = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const exceptions = [];
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.exceptionThrown") {
    exceptions.push(message.params.exceptionDetails);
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
  const response = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  return response.result.result.value;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await send("Runtime.enable");
await send("Page.enable");
await send("Page.reload", { ignoreCache: true });
await send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await wait(1800);

const initial = await evaluate(`(() => ({
  recordingsButton: Array.from(document.querySelectorAll(".top-action")).some((button) => button.textContent.includes("录制文件")),
  mainMenuHidden: getComputedStyle(document.querySelector(".main-menu-trigger")).display === "none",
  libraryCandidates: Array.from(document.querySelectorAll('[class*="library"], [aria-label*="素材"], [aria-label*="Library"]'))
    .slice(0, 8)
    .map((element) => ({
      tag: element.tagName,
      className: element.className,
      ariaLabel: element.getAttribute("aria-label"),
      text: element.textContent.trim().slice(0, 40),
    })),
}))()`);
await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("录制文件"))?.click()`);
await wait(150);
const recordingsModal = await evaluate(`(() => ({
  visible: Boolean(document.querySelector(".recordings-modal")),
  emptyState: document.querySelector(".recordings-modal")?.textContent.includes("还没有录制文件") ?? false,
}))()`);
await evaluate(`document.querySelector('[aria-label="关闭录制文件"]')?.click()`);

const libraryClicked = await evaluate(`(() => {
  const button = document.querySelector(".library-button, [aria-label*='素材库'], [aria-label*='Library']");
  button?.click();
  return Boolean(button);
})()`);
await wait(300);
const libraryOpened = await evaluate(`(() => {
  const input = document.querySelector('[aria-label="素材库"], [aria-label="Library"]');
  return {
    checked: input?.checked ?? false,
    visiblePanelText: Array.from(document.querySelectorAll("div")).some((element) => {
      const text = element.textContent.trim();
      const rect = element.getBoundingClientRect();
      return rect.width > 200 && rect.height > 120 && (
        text.includes("个人素材库") ||
        text.includes("浏览素材库") ||
        text.includes("Personal Library")
      );
    }),
  };
})()`);

console.log("initial UI:", initial);
console.log("recordings modal:", recordingsModal);
console.log("library clicked:", libraryClicked);
console.log("library opened:", libraryOpened);
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
