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
await wait(1200);
console.log(await evaluate(`Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("开启摄像头"))?.click(), "permission requested"`));
await wait(1800);
console.log("after permission:", await evaluate(`document.querySelector(".record-dock")?.innerText`));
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
console.log("exceptions:", exceptions.map((item) => item.exception?.description ?? item.text));
socket.close();
