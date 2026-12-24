#!/usr/bin/env bun
/**
 * What one visit costs. A cold visit in T3's headless Chrome, on a slow phone
 * line (1.6 Mb/s, 150 ms) with a slow chip (4x), left alone for a while.
 *   bun load.mjs [url] [--wide] [--fast] [--wait 5] [--list] [--runs 3] [--scroll]
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = argv[0]?.startsWith("http") ? argv[0] : "http://localhost:4392/";
const tools = join(homedir(), ".t3/tools/chrome-headless-shell");
const bin = readdirSync(tools, { recursive: true }).map((f) => join(tools, String(f))).find((f) => f.endsWith("/chrome-headless-shell") && !f.includes(".app/"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run() {
  const dir = mkdtempSync(join(tmpdir(), "load-"));
  const chrome = spawn(bin, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", "--remote-debugging-port=0", `--user-data-dir=${dir}/p`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const ws = await new Promise((ok) => { let all = ""; chrome.stderr.on("data", (d) => { all += d; const m = /ws:\/\/[^\s]+/.exec(all); if (m) ok(m[0]); }); });
  const sock = new WebSocket(ws);
  await new Promise((ok) => (sock.onopen = ok));
  let id = 0, sessionId;
  const waiting = new Map(), reqs = new Map(), said = [];
  let t0 = 0;
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return waiting.get(m.id)?.(m);
    const p = m.params;
    if (m.method === "Network.requestWillBeSent") { t0 ||= p.timestamp; reqs.set(p.requestId, { url: p.request.url, type: p.type, at: p.timestamp - t0, bytes: 0, pri: p.request.initialPriority }); }
    if (m.method === "Network.loadingFinished" && reqs.has(p.requestId)) Object.assign(reqs.get(p.requestId), { bytes: p.encodedDataLength, done: p.timestamp - t0 });
    if (m.method === "Runtime.exceptionThrown") said.push(p.exceptionDetails.exception?.description);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; waiting.set(n, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); sock.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  for (const d of ["Page", "Runtime", "Network", "Performance"]) await send(`${d}.enable`);
  await send("Emulation.setDeviceMetricsOverride", has("wide") ? { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false } : { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  if (!has("fast")) {
    await send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8) * 0.9, uploadThroughput: (750e3 / 8) * 0.9 });
    await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__p={cls:0,lcp:0,el:'',long:[]};
new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__p.cls+=e.value}).observe({type:'layout-shift',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries()){__p.lcp=e.startTime;__p.el=(e.element?.tagName||'')+' '+(e.element?.className||'').toString().slice(0,30)}}).observe({type:'largest-contentful-paint',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())__p.long.push([Math.round(e.startTime),Math.round(e.duration)])}).observe({type:'longtask',buffered:true});` });
  const trace = [];
  if (has("trace")) { const was = sock.onmessage; sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Tracing.dataCollected") trace.push(...m.params.value); else if (m.method === "Tracing.tracingComplete") trace.done?.(); else was(e); };
    await send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "blink.user_timing", "loading", "v8.execute"] } }); }
  await send("Page.navigate", { url });
  await sleep(1000 * Number(opt("wait", 5)));
  if (has("sweep")) {
    /* A mouse on its way down the page, never stopping: --sweep ms per row. */
    const before = [...reqs.values()].length;
    const spots = await js(`[...document.querySelectorAll('li[data-entry]')].map(e=>{const r=e.getBoundingClientRect();return[r.left+120,r.top+r.height/2]})`);
    for (const [x, y] of spots) {
      if (y > 890) await js(`scrollBy({top:300,behavior:'instant'})`);
      const steps = Math.max(1, Math.round(Number(opt("sweep", 80)) / 16));
      for (let k = 0; k < steps; k++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + k, y: Math.min(y, 890) + k * (22 / steps) - 11 }); await sleep(14); }
    }
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1300, y: 40 });
    await sleep(6000);
    const more = [...reqs.values()].slice(before);
    console.log(`sweep: ${more.length} more requests, ${(more.reduce((n, r) => n + r.bytes, 0) / 1024).toFixed(0)} KB`);
    for (const r of more.sort((a, b) => b.bytes - a.bytes).slice(0, 14)) console.log(`   ${(r.bytes / 1024).toFixed(0).padStart(6)} KB ${r.url.replace(/^https?:\/\/[^/]+/, "")}`);
  }
  if (has("scroll")) { await js(`scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(2500); }
  const p = await js(`(()=>{const n=performance.getEntriesByType('navigation')[0];const f=performance.getEntriesByName('first-contentful-paint')[0];return{...__p,fcp:f?.startTime,dcl:n.domContentLoadedEventEnd,load:n.loadEventEnd,heap:performance.memory?.usedJSHeapSize,nodes:document.querySelectorAll('*').length}})()`);
  const m = Object.fromEntries((await send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  if (has("trace")) { const end = new Promise((r) => (trace.done = r)); await send("Tracing.end"); await end;
    const nav = trace.find((e) => e.name === "navigationStart" && e.args?.data?.documentLoaderURL?.startsWith("http")) ?? trace.find((e) => e.name === "navigationStart");
    const fcp = trace.find((e) => e.name === "firstContentfulPaint" && e.ts > nav.ts);
    const until = Number(opt("until", 0)) * 1000 || fcp.ts - nav.ts;
    const rows = trace.filter((e) => e.ph === "X" && e.pid === nav.pid && e.tid === nav.tid && e.ts >= nav.ts && e.ts - nav.ts < until && e.dur > 3000).sort((a, b) => a.ts - b.ts);
    for (const e of rows) console.log(String(Math.round((e.ts - nav.ts) / 1000)).padStart(6), (e.dur / 1000).toFixed(1).padStart(7), "ms", e.name, JSON.stringify(e.args?.data ?? e.args?.beginData ?? {}).slice(0, 150)); }
  chrome.kill("SIGKILL");
  setTimeout(() => rmSync(dir, { recursive: true, force: true }), 300);
  return { p, m, said, reqs: [...reqs.values()].filter((r) => r.url.startsWith("http")) };
}
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const all = [];
for (let i = 0; i < Number(opt("runs", 3)); i++) all.push(await run());
const g = (f) => Math.round(mid(all.map(f)));
const last = all.at(-1);
const kb = (n) => (n / 1024).toFixed(1);
console.log(`${url} fcp ${g((r) => r.p.fcp)} lcp ${g((r) => r.p.lcp)} (${last.p.el}) dcl ${g((r) => r.p.dcl)} load ${g((r) => r.p.load)} cls ${last.p.cls.toFixed(4)} | bytes ${kb(last.reqs.reduce((n, r) => n + r.bytes, 0))} KB in ${last.reqs.length} | script ${g((r) => r.m.ScriptDuration * 1000)} layout ${g((r) => r.m.LayoutDuration * 1000)} style ${g((r) => r.m.RecalcStyleDuration * 1000)} task ${g((r) => r.m.TaskDuration * 1000)} ms | long ${JSON.stringify(last.p.long)} | heap ${kb(last.p.heap)} KB, ${last.p.nodes} els ${last.said.length ? `| SAID ${last.said}` : ""}`);
if (has("list")) for (const r of last.reqs) console.log(`${String(Math.round(r.at * 1000)).padStart(5)} -> ${String(Math.round((r.done ?? 0) * 1000)).padStart(5)} ${kb(r.bytes).padStart(6)} KB ${r.pri.padEnd(8)} ${r.url.replace(/^https?:\/\/[^/]+/, "")}`);
process.exit(0);
