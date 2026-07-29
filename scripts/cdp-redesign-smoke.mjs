const cdpPort = process.env.CDP_PORT ?? "9222";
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

console.log("infinite canvas:", await evaluate(`Boolean(document.querySelector(".infinite-canvas .excalidraw"))`));
console.log("fixed frame removed:", await evaluate(`!document.querySelector(".recording-frame")`));
const textToolLabel = await evaluate(`(() => {
  const button = Array.from(document.querySelectorAll(".infinite-canvas [aria-label]")).find((candidate) =>
    /text|文本/i.test([candidate.getAttribute("aria-label"), candidate.getAttribute("title")].filter(Boolean).join(" "))
  );
  button?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: 700, clientY: 80 }));
  button?.click();
  return button?.getAttribute("aria-label") || button?.getAttribute("title") || null;
})()`);
if (!textToolLabel) {
  await evaluate(`document.activeElement?.blur()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "t", code: "KeyT" });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "t", code: "KeyT" });
}
console.log("text tool:", textToolLabel ?? "keyboard T");
await wait(180);
console.log("auto text properties:", await evaluate(`document.querySelector(".property-tabs button.active")?.textContent.includes("文字")`));

await evaluate(`Array.from(document.querySelectorAll(".property-tabs button")).find((button) => button.textContent.includes("文字"))?.click()`);
await wait(150);
console.log("font cards:", await evaluate(`document.querySelectorAll(".font-choice-grid button").length`));
await evaluate(`document.querySelectorAll(".font-choice-grid button")[1]?.click()`);
await wait(150);
console.log("font selection:", await evaluate(`document.querySelector(".font-choice-grid button.active small")?.textContent`));

await evaluate(`Array.from(document.querySelectorAll(".property-tabs button")).find((button) => button.textContent.includes("图形"))?.click()`);
await wait(150);
console.log("theme cards:", await evaluate(`document.querySelectorAll(".theme-card").length`));
await evaluate(`document.querySelectorAll(".theme-card")[0]?.click()`);
await wait(250);
console.log("active theme:", await evaluate(`document.querySelector(".theme-card.active strong")?.textContent`));

const guideWasHidden = await evaluate(`!document.querySelector(".capture-guide")?.classList.contains("visible")`);
if (guideWasHidden) {
  await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("录制范围"))?.click()`);
  await wait(150);
}
console.log("capture guide visible:", await evaluate(`document.querySelector(".capture-guide")?.classList.contains("visible")`));
console.log("separate preview removed:", await evaluate(`!document.querySelector(".preview-window")`));

const teleprompterWasOpen = await evaluate(`Boolean(document.querySelector(".teleprompter-window"))`);
if (!teleprompterWasOpen) {
  await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("提词器"))?.click()`);
  await wait(150);
}
console.log("teleprompter open:", await evaluate(`Boolean(document.querySelector(".teleprompter-window"))`));
const beforeDrag = await evaluate(`document.querySelector(".teleprompter-window")?.getAttribute("style")`);
await evaluate(`(() => {
  const handle = document.querySelector(".teleprompter-handle");
  handle?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: 500, clientY: 100 }));
  window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 610, clientY: 180 }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 610, clientY: 180 }));
})()`);
await wait(150);
const afterDrag = await evaluate(`document.querySelector(".teleprompter-window")?.getAttribute("style")`);
console.log("teleprompter moved:", beforeDrag !== afterDrag);
await evaluate(`(() => {
  const range = document.querySelector('.teleprompter-window input[type="range"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(range, "0.5");
  range.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
await wait(150);
console.log("teleprompter opacity:", await evaluate(`getComputedStyle(document.querySelector(".teleprompter-window")).opacity`));
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
