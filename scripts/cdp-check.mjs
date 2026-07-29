const cdpPort = process.env.CDP_PORT ?? "9222";
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:5173";
const pages = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((response) => response.json());
let page = pages.find((candidate) => candidate.type === "page" && candidate.url.startsWith(appUrl));
if (!page) {
  const created = await fetch(
    `http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(appUrl)}`,
    { method: "PUT" },
  ).then((response) => response.json());
  page = created;
}
if (!page) throw new Error("Local page not found");

const socket = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const events = [];

socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.exceptionThrown" || message.method === "Runtime.consoleAPICalled") {
    events.push(message);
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
  width: 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await new Promise((resolve) => setTimeout(resolve, 2500));
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    root: document.querySelector("#root")?.innerText?.slice(0, 500),
    htmlLength: document.querySelector("#root")?.innerHTML.length,
    bodyText: document.body.innerText.slice(0, 500)
  })`,
  returnByValue: true,
});
const screenshot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
const { writeFile } = await import("node:fs/promises");
await writeFile(new URL("../qa-home.png", import.meta.url), Buffer.from(screenshot.result.data, "base64"));

console.log(result.result.result.value);
for (const event of events) {
  const detail = event.params.exceptionDetails;
  if (detail) {
    console.log("EXCEPTION", detail.text, detail.exception?.description, detail.url, detail.lineNumber);
  } else {
    console.log("CONSOLE", event.params.type, event.params.args?.map((arg) => arg.value ?? arg.description).join(" "));
  }
}
socket.close();
