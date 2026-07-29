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
await wait(250);

const size = await evaluate(`(() => {
  const stage = document.querySelector(".stage-column").getBoundingClientRect();
  const guide = document.querySelector(".capture-guide").getBoundingClientRect();
  return {
    stageWidth: stage.width,
    stageHeight: stage.height,
    guideWidth: guide.width,
    guideHeight: guide.height,
    widthCoverage: guide.width / stage.width,
  };
})()`);
const layerOrder = await evaluate(`(() => ({
  interactive: getComputedStyle(document.querySelector(".excalidraw__canvas.interactive")).zIndex,
  output: getComputedStyle(document.querySelector(".capture-output-canvas")).zIndex,
  outputPointerEvents: getComputedStyle(document.querySelector(".capture-output-canvas")).pointerEvents,
}))()`);
const guideForSelection = await evaluate(`(() => {
  const guide = document.querySelector(".capture-guide").getBoundingClientRect();
  return { left: guide.left, top: guide.top, width: guide.width, height: guide.height };
})()`);
const selectionStart = {
  x: guideForSelection.left + guideForSelection.width * 0.12,
  y: guideForSelection.top + guideForSelection.height * 0.62,
};
const selectionEnd = {
  x: guideForSelection.left + guideForSelection.width * 0.42,
  y: guideForSelection.top + guideForSelection.height * 0.84,
};
await send("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: selectionStart.x,
  y: selectionStart.y,
  button: "left",
  clickCount: 1,
});
await send("Input.dispatchMouseEvent", {
  type: "mouseMoved",
  x: selectionEnd.x,
  y: selectionEnd.y,
  button: "left",
  buttons: 1,
});
await wait(120);
const selectionScreenshot = await send("Page.captureScreenshot", {
  format: "png",
  captureBeyondViewport: false,
});
const { writeFile } = await import("node:fs/promises");
await writeFile(
  new URL("../qa-selection-layer.png", import.meta.url),
  Buffer.from(selectionScreenshot.result.data, "base64"),
);
await send("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: selectionEnd.x,
  y: selectionEnd.y,
  button: "left",
  clickCount: 1,
});
await evaluate(`(() => {
  const handle = document.querySelector(".capture-resize-handle");
  const guide = document.querySelector(".capture-guide").getBoundingClientRect();
  handle.dispatchEvent(new PointerEvent("pointerdown", {
    bubbles: true,
    pointerId: 7,
    clientX: guide.right,
    clientY: guide.bottom,
  }));
  window.dispatchEvent(new PointerEvent("pointermove", {
    bubbles: true,
    pointerId: 7,
    clientX: guide.left + guide.width * 0.78,
    clientY: guide.top + guide.height * 0.78,
  }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7 }));
})()`);
await wait(200);
const resized = await evaluate(`(() => {
  const stage = document.querySelector(".stage-column").getBoundingClientRect();
  const guide = document.querySelector(".capture-guide").getBoundingClientRect();
  return {
    guideWidth: guide.width,
    widthCoverage: guide.width / stage.width,
    changed: guide.width < ${size.guideWidth - 10},
  };
})()`);

await evaluate(`document.querySelector(".capture-lock-toggle")?.click()`);
await wait(150);
const lockedState = await evaluate(`(() => ({
  label: document.querySelector(".capture-lock-toggle")?.textContent.trim(),
  status: document.querySelector(".canvas-status small")?.textContent.trim(),
  ratiosDisabled: Array.from(document.querySelectorAll(".ratio-control button")).every((button) => button.disabled),
  zoomBefore: document.querySelector(".excalidraw .zoom-actions")?.textContent.trim(),
}))()`);

await evaluate(`(() => {
  const target = document.querySelector(".infinite-canvas .excalidraw");
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
    deltaY: -420,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }));
})()`);
await wait(350);
const zoomAfter = await evaluate(`document.querySelector(".excalidraw .zoom-actions")?.textContent.trim()`);

await evaluate(`document.querySelector(".capture-lock-toggle")?.click()`);
await wait(100);
const unlocked = await evaluate(`(() => ({
  label: document.querySelector(".capture-lock-toggle")?.textContent.trim(),
  ratiosEnabled: Array.from(document.querySelectorAll(".ratio-control button")).every((button) => !button.disabled),
}))()`);
await evaluate(`Array.from(document.querySelectorAll(".ratio-control button")).find((button) => button.textContent.trim() === "3:4")?.click()`);
await wait(250);
const portraitLayout = await evaluate(`(() => {
  const guide = document.querySelector(".capture-guide").getBoundingClientRect();
  const dock = document.querySelector(".record-dock").getBoundingClientRect();
  return {
    guideHeight: guide.height,
    guideBottom: guide.bottom,
    dockTop: dock.top,
    clearsDock: guide.bottom < dock.top,
  };
})()`);

console.log("capture size:", size);
console.log("layer order:", layerOrder);
console.log("resized capture:", resized);
console.log("locked state:", lockedState);
console.log("zoom after locked wheel:", zoomAfter);
console.log("viewport stayed locked:", lockedState.zoomBefore === zoomAfter);
console.log("unlocked state:", unlocked);
console.log("portrait layout:", portraitLayout);
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
