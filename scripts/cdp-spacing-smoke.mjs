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
if (!(await evaluate(`document.querySelector(".capture-guide")?.classList.contains("visible")`))) {
  await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("录制范围"))?.click()`);
}

await evaluate(`(() => {
  const setValue = (element, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  setValue(document.querySelector('[aria-label="成片标题"]'), "第一行标题\\n第二行标题");
  setValue(document.querySelector('[aria-label="成片正文"]'), "第一行正文\\n第二行正文");
})()`);
await wait(200);
await evaluate(`Array.from(document.querySelectorAll(".property-tabs button")).find((button) => button.textContent.includes("文字"))?.click()`);
await wait(100);

const setRange = async (label, value) => evaluate(`(() => {
  const input = document.querySelector('[aria-label="${label}"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(input, "${value}");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
})()`);
await setRange("标题行距", "1.5");
await setRange("标题与正文间距", "6");
await evaluate(`Array.from(document.querySelectorAll(".target-switch button")).find((button) => button.textContent.trim() === "正文")?.click()`);
await wait(100);
await setRange("正文行距", "2");
await wait(350);

const values = await evaluate(`(() => ({
  titleLineHeight: document.querySelector('[aria-label="标题行距"]') === null
    ? "hidden while body selected"
    : document.querySelector('[aria-label="标题行距"]').value,
  bodyLineHeight: document.querySelector('[aria-label="正文行距"]')?.value,
  blockGap: document.querySelector('[aria-label="标题与正文间距"]')?.value,
  guideRatio: (() => {
    const rect = document.querySelector(".capture-guide").getBoundingClientRect();
    return rect.width / rect.height;
  })(),
}))()`);
const guide = await evaluate(`(() => {
  const rect = document.querySelector(".capture-guide").getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
})()`);
const screenshot = await send("Page.captureScreenshot", {
  format: "png",
  clip: { ...guide, scale: 1 },
  captureBeyondViewport: false,
});
const { writeFile } = await import("node:fs/promises");
await writeFile(
  new URL("../qa-text-spacing.png", import.meta.url),
  Buffer.from(screenshot.result.data, "base64"),
);

console.log("spacing values:", values);
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
