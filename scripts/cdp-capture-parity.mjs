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

await evaluate(`Array.from(document.querySelectorAll(".ratio-control button")).find((button) => button.textContent.trim() === "3:4")?.click()`);
await evaluate(`Array.from(document.querySelectorAll(".property-tabs button")).find((button) => button.textContent.includes("图形"))?.click()`);
await wait(100);
await evaluate(`Array.from(document.querySelectorAll(".theme-card")).find((button) => button.textContent.includes("黑板粉笔"))?.click()`);
await wait(350);
if (!(await evaluate(`document.querySelector(".capture-guide")?.classList.contains("visible")`))) {
  await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("录制范围"))?.click()`);
}
await wait(500);

const parity = await evaluate(`(() => {
  const source = document.querySelector(".infinite-canvas canvas.excalidraw__canvas.static");
  const guide = document.querySelector(".capture-guide");
  const output = document.querySelector(".capture-output-canvas");
  if (!source || !guide || !output) {
    return {
      error: "missing canvas",
      source: Boolean(source),
      guide: Boolean(guide),
      output: Boolean(output),
      guideMarkup: guide?.innerHTML.slice(0, 300),
    };
  }
  const sourceRect = source.getBoundingClientRect();
  const guideRect = guide.getBoundingClientRect();
  const sourceContext = source.getContext("2d");
  const outputContext = output.getContext("2d");
  const samples = [[0.5, 0.5], [0.18, 0.72], [0.72, 0.72]];
  const pixels = samples.map(([nx, ny]) => {
    const sx = Math.round((guideRect.left - sourceRect.left + guideRect.width * nx) * source.width / sourceRect.width);
    const sy = Math.round((guideRect.top - sourceRect.top + guideRect.height * ny) * source.height / sourceRect.height);
    const ox = Math.round(output.width * nx);
    const oy = Math.round(output.height * ny);
    return {
      source: Array.from(sourceContext.getImageData(sx, sy, 1, 1).data),
      output: Array.from(outputContext.getImageData(ox, oy, 1, 1).data),
    };
  });
  return {
    guideRatio: guideRect.width / guideRect.height,
    outputRatio: output.width / output.height,
    sourceBackground: pixels[0].source,
    outputBackground: pixels[0].output,
    samplesMatch: pixels.every((sample) =>
      sample.source.every((channel, index) => Math.abs(channel - sample.output[index]) <= 2)
    ),
    pixels,
  };
})()`);
console.log("parity:", parity);
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
await evaluate(`document.querySelector('.infinite-canvas [aria-label="Selection"]')?.click()`);
if (await evaluate(`Boolean(document.querySelector(".teleprompter-window"))`)) {
  await evaluate(`Array.from(document.querySelectorAll(".top-action")).find((button) => button.textContent.includes("提词器"))?.click()`);
}
await wait(150);
socket.close();
