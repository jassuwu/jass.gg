#!/usr/bin/env bun
/**
 * Play one row in T3's own headless Chrome (real graphics card, nothing
 * installed) and make a contact sheet of it.
 *
 *   bun look.mjs <out.jpg> <row|css|none> [--url u] [--hover] [--dark|--light]
 *     [--size 1280x800] [--at 0.3,1,2,…] [--cols 4] [--touch] [--reduce]
 *     [--then "js run after the last picture"] [--move "x,y;x,y"] [--cpu 4]
 *
 * Prints errors, the frame gaps while it ran, and what `--then` returned.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const argv = process.argv.slice(2);
const opt = (name, or) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? or : argv[i + 1];
};
const has = (name) => argv.includes(`--${name}`);
const [out, what] = argv;
const url = opt("url", "http://localhost:4391/");
const [W, H] = opt("size", "1280x800").split("x").map(Number);
const at = opt("at", "0.3,0.8,1.5,2.5,4,6,8,11").split(",").map(Number);
const dir = mkdtempSync(join(tmpdir(), "look-"));
const tools = join(homedir(), ".t3/tools/chrome-headless-shell");
const bin = readdirSync(tools, { recursive: true })
  .map((f) => join(tools, String(f)))
  .find((f) => f.endsWith("/chrome-headless-shell") && !f.includes(".app/"));
const chrome = spawn(
  bin,
  [
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    "--remote-debugging-port=0",
    `--user-data-dir=${dir}/profile`,
    `--window-size=${W},${H}`,
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const quit = () => {
  chrome.kill("SIGKILL");
  setTimeout(() => {
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
  }, 200);
};
setTimeout(() => {
  console.error("gave up after 90 s");
  process.exitCode = 1;
  quit();
}, 90_000).unref();
const ws = await new Promise((ok) => {
  let all = "";
  chrome.stderr.on("data", (d) => {
    all += d;
    const m = /ws:\/\/[^\s]+/.exec(all);
    if (m) ok(m[0]);
  });
});
const sock = new WebSocket(ws);
await new Promise((ok) => (sock.onopen = ok));
let id = 0;
const waiting = new Map();
const said = [];
sock.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) return waiting.get(m.id)?.(m);
  if (m.method === "Runtime.exceptionThrown")
    said.push(
      m.params.exceptionDetails.exception?.description ??
        m.params.exceptionDetails.text,
    );
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error")
    said.push(`${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  if (
    m.method === "Runtime.consoleAPICalled" &&
    ["error", "warning"].includes(m.params.type)
  )
    said.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
};
let sessionId;
const send = (method, params = {}) =>
  new Promise((ok, no) => {
    const n = ++id;
    waiting.set(n, (m) =>
      m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result),
    );
    sock.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
({ sessionId } = await send("Target.attachToTarget", {
  targetId,
  flatten: true,
}));
const js = async (expression) => {
  const r = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails)
    throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const d of ["Page", "Runtime", "Log"]) await send(`${d}.enable`);
await send("Emulation.setDeviceMetricsOverride", {
  width: W,
  height: H,
  deviceScaleFactor: Number(opt("dpr", 1)),
  mobile: has("touch"),
});
if (has("touch"))
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
if (opt("cpu"))
  await send("Emulation.setCPUThrottlingRate", { rate: Number(opt("cpu")) });
await send("Emulation.setEmulatedMedia", {
  features: [
    {
      name: "prefers-color-scheme",
      value: has("light") ? "light" : "dark",
    },
    ...(has("reduce")
      ? [{ name: "prefers-reduced-motion", value: "reduce" }]
      : []),
  ],
});
await send("Page.navigate", { url });
await js(
  `new Promise(r=>document.readyState==='complete'?r():addEventListener('load',r))`,
);
await sleep(1800);
const row = /^[\w.-]+$/.test(what)
  ? `li[data-entry="${what}"] > a + span`
  : what;
const mouse = (type, x, y, more = {}) =>
  send("Input.dispatchMouseEvent", { type, x, y, ...more });
let spot = { x: W / 2, y: H / 2 };
if (what !== "none") {
  spot = await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(row)});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return{x:r.left+Math.min(60,r.width/2),y:r.top+r.height/2}})()`,
  );
  await sleep(300);
}
await js(
  `window.__gaps=[];(()=>{let p=performance.now();const f=n=>{__gaps.push(n-p);p=n;requestAnimationFrame(f)};requestAnimationFrame(f)})()`,
);
if (what !== "none") {
  await mouse("mouseMoved", spot.x - 3, spot.y);
  await sleep(120);
  await mouse("mouseMoved", spot.x, spot.y);
}
const t0 = performance.now() + (has("hover") ? 500 : 0);
if (what !== "none" && !has("hover")) {
  if (has("touch")) {
    await send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [spot],
    });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    const b = { button: "left", clickCount: 1 };
    await mouse("mousePressed", spot.x, spot.y, b);
    await mouse("mouseReleased", spot.x, spot.y, b);
  }
}
const moves = (opt("move", "") || "").split(";").filter(Boolean);
let i = 0;
for (const t of at) {
  const left = t0 + t * 1000 - performance.now();
  if (left > 0) await sleep(left);
  const next = moves.shift();
  if (next) {
    const [x, y] = next.split(",").map(Number);
    await mouse("mouseMoved", x, y);
  }
  const { data } = await send("Page.captureScreenshot", {
    format: "jpeg",
    quality: 82,
  });
  writeFileSync(
    `${dir}/${String(i++).padStart(3, "0")}.jpg`,
    Buffer.from(data, "base64"),
  );
}
const gaps = (await js("__gaps")).slice(5).sort((a, b) => a - b);
const q = (p) => gaps[Math.floor((gaps.length - 1) * p)]?.toFixed(1);
console.log(
  `frames ${gaps.length} | gap median ${q(0.5)} p95 ${q(0.95)} longest ${q(1)} ms (pictures cost time)`,
);
if (opt("then"))
  console.log("then:", JSON.stringify(await js(`(async()=>{${opt("then")}})()`)));
if (said.length) console.log("said:", [...new Set(said)].join("\n      "));
const cols = Number(opt("cols", Math.min(4, i)));
const wide = Math.min(W, Math.floor(1800 / cols));
await new Promise((ok) =>
  spawn(
    "ffmpeg",
    // prettier-ignore
    ["-v", "error", "-y", "-framerate", "1", "-i", `${dir}/%03d.jpg`, "-vf",
     `scale=${wide}:-2,tile=${cols}x${Math.ceil(i / cols)}:padding=4:color=gray`,
     "-frames:v", "1", "-q:v", "4", out],
    { stdio: "inherit" },
  ).on("close", ok),
);
console.log(out);
quit();
