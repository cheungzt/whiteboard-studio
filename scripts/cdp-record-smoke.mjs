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
await wait(1800);
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("开启摄像头"))?.click(), "permission requested"`));
await wait(1800);
console.log("after permission:", await evaluate(`document.querySelector(".record-dock")?.innerText`));
console.log("capture guide:", await evaluate(`document.querySelector(".capture-guide")?.classList.contains("visible")`));
console.log(await evaluate(`document.querySelector(".camera-settings-toggle")?.click(), "camera settings opened"`));
await wait(200);
console.log(await evaluate(`(() => {
  const size = document.querySelector('[aria-label="头像尺寸"]');
  const border = document.querySelector('[aria-label="头像边框粗细"]');
  const setRange = (input, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  setRange(size, "40");
  setRange(border, "18");
  return "camera parameters changed";
})()`));
await wait(200);
console.log("camera parameters:", await evaluate(`(() => ({
  size: document.querySelector('[aria-label="头像尺寸"]')?.value,
  border: document.querySelector('[aria-label="头像边框粗细"]')?.value,
}))()`));
console.log("camera frame:", await evaluate(`(() => {
  const video = document.querySelector(".camera-source-video");
  const canvas = document.querySelector(".capture-output-canvas");
  if (!video || !canvas) return { readyState: -1, visiblePixels: false };
  const scale = Number(document.querySelector('[aria-label="头像尺寸"]')?.value ?? 20) / 100;
  const diameter = Math.round(Math.min(canvas.width, canvas.height) * scale);
  const left = canvas.width - diameter - canvas.width * 0.045;
  const top = canvas.height - diameter - canvas.height * 0.055;
  const x = left + diameter / 2;
  const y = top + diameter / 2;
  const context = canvas.getContext("2d");
  const pixel = Array.from(context.getImageData(x, y, 1, 1).data);
  const background = Array.from(context.getImageData(3, canvas.height - 3, 1, 1).data);
  let changedSamples = 0;
  for (let sampleY = top; sampleY < top + diameter; sampleY += 12) {
    for (let sampleX = left; sampleX < left + diameter; sampleX += 12) {
      const sample = Array.from(context.getImageData(sampleX, sampleY, 1, 1).data);
      if (sample.slice(0, 3).some((channel, index) => Math.abs(channel - background[index]) > 8)) changedSamples += 1;
    }
  }
  return {
    readyState: video.readyState,
    paused: video.paused,
    streamActive: video.srcObject?.active ?? false,
    tracks: video.srcObject?.getTracks().map((track) => ({
      kind: track.kind,
      readyState: track.readyState,
      enabled: track.enabled,
    })) ?? [],
    pixel,
    changedSamples,
    visiblePixels: changedSamples > 0,
  };
})()`));
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("开始录制"))?.click(), "record clicked"`));
await wait(3200);
console.log("during record:", await evaluate(`document.querySelector(".record-dock")?.innerText`));
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("暂停"))?.click(), "pause clicked"`));
await wait(900);
console.log("while paused:", await evaluate(`document.querySelector(".record-dock")?.innerText`));
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("继续"))?.click(), "resume clicked"`));
await wait(1100);
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("完成 Take"))?.click(), "stop clicked"`));
await wait(2600);
console.log("take bar:", await evaluate(`document.querySelector(".takes-bar")?.innerText`));
console.log("recordings modal:", await evaluate(`(() => ({
  visible: Boolean(document.querySelector(".recordings-modal")),
  hasVideo: Boolean(document.querySelector(".recordings-modal video")),
  hasDownload: document.querySelector(".recordings-modal")?.textContent.includes("下载视频") ?? false,
}))()`));
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
