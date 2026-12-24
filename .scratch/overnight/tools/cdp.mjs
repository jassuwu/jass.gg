/** T3's headless Chrome, driven over its own protocol. Nothing installed. */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
const tools = join(homedir(), ".t3/tools/chrome-headless-shell");
const bin = readdirSync(tools, { recursive: true }).map((f) => join(tools, String(f))).find((f) => f.endsWith("/chrome-headless-shell") && !f.includes(".app/"));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function chrome(more = []) {
  const dir = mkdtempSync(join(tmpdir(), "cdp-"));
  const kid = spawn(bin, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--enable-precise-memory-info", "--js-flags=--expose-gc", "--remote-debugging-port=0", `--user-data-dir=${dir}/p`, ...more, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  process.on("exit", () => { kid.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
  const ws = await new Promise((ok) => { let all = ""; kid.stderr.on("data", (d) => { all += d; const m = /ws:\/\/[^\s]+/.exec(all); if (m) ok(m[0]); }); });
  const sock = new WebSocket(ws);
  await new Promise((ok) => (sock.onopen = ok));
  let id = 0;
  const waiting = new Map();
  const ears = new Map();
  sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) return waiting.get(m.id)?.(m); ears.get(m.sessionId)?.(m.method, m.params); };
  const call = (sessionId) => (method, params = {}) => new Promise((ok, no) => { const n = ++id; waiting.set(n, (m) => { waiting.delete(n); m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result); }); sock.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const top = call(undefined);
  return {
    async tab({ w = 1440, h = 900, dpr = 2, phone = false, cpu = 1, light = false, hear } = {}) {
      const { browserContextId } = await top("Target.createBrowserContext");
      const { targetId } = await top("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await top("Target.attachToTarget", { targetId, flatten: true });
      const send = call(sessionId);
      const said = [], reqs = new Map();
      ears.set(sessionId, (method, p) => {
        if (method === "Network.requestWillBeSent") reqs.set(p.requestId, { url: p.request.url, bytes: 0 });
        if (method === "Network.loadingFinished" && reqs.has(p.requestId)) reqs.get(p.requestId).bytes = p.encodedDataLength;
        if (method === "Runtime.exceptionThrown") said.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
        if (method === "Log.entryAdded" && ["error", "warning"].includes(p.entry.level)) said.push(p.entry.text);
        if (method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(p.type)) said.push(p.args.map((a) => a.value ?? a.description).join(" "));
        hear?.(method, p);
      });
      for (const d of ["Page", "Runtime", "Network", "Performance", "Log"]) await send(`${d}.enable`);
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dpr, mobile: phone });
      if (phone) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
      if (cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: cpu });
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: light ? "light" : "dark" }] });
      const js = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "js"); return r.result.value; };
      const mouse = (type, x, y, m = {}) => send("Input.dispatchMouseEvent", { type, x, y, ...m });
      return {
        send, js, mouse, said, reqs,
        async open(url, wait = 1200) { await send("Page.navigate", { url }); await js(`new Promise(r=>document.readyState==='complete'?r():addEventListener('load',r))`); await sleep(wait); },
        async click(x, y) { await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y, { button: "left", clickCount: 1 }); await sleep(40); await mouse("mouseReleased", x, y, { button: "left", clickCount: 1 }); },
        async tap(x, y) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(50); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); },
        key: async (key, code = key, n = { Escape: 27 }[key]) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: n }); },
        close: () => top("Target.closeTarget", { targetId }).catch(() => {}),
      };
    },
    quit() { kid.kill("SIGKILL"); setTimeout(() => rmSync(dir, { recursive: true, force: true }), 300); },
  };
}
