#!/usr/bin/env bun
/** Play each act n times in one page and see what is left behind.
 *   bun leak.mjs [--only a,b] [--times 5] [--secs 1.6] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = opt("url", "http://localhost:4392/");
const H = `[...document.querySelectorAll('[role="button"]')]`;
const c = await chrome();
const first = await c.tab();
await first.open(url);
let names = await first.js(`${H}.map(e=>e.closest('li[data-entry]')?.dataset.entry??e.textContent.trim().slice(0,22))`);
await first.close();
const only = opt("only", "").split(",").filter(Boolean);
const jobs = names.map((n, i) => [n, i]).filter(([n]) => !only.length || only.some((o) => n.startsWith(o)));
const one = async ([name, i]) => {
  const t = await c.tab({ w: 1280, h: 800, dpr: 1 });
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__gl=[];const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){const r=g.call(this,k,...a);if(r&&/webgl/.test(k)&&!__gl.some(w=>w.deref()===r))__gl.push(new WeakRef(r));return r};window.__on=0;const A=EventTarget.prototype.addEventListener` });
  await t.open(url, 3500);
  const look = async () => {
    for (let k = 0; k < 3; k++) { await t.send("HeapProfiler.collectGarbage"); await sleep(60); }
    const m = Object.fromEntries((await t.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    const p = await t.js(`({gl:__gl.map(w=>w.deref()).filter(g=>g&&!g.isContextLost()).length,body:document.body.children.length})`);
    return { heap: m.JSHeapUsedSize / 1048576, nodes: m.Nodes, ears: m.JSEventListeners, buffers: (m.ArrayBufferContents ?? 0), ...p };
  };
  const seen = [await look()];
  for (let n = 0; n < Number(opt("times", 5)); n++) {
    const p = await t.js(`(()=>{const e=${H}[${i}];e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+Math.min(30,r.width/2),r.top+r.height/2]})()`);
    await sleep(120);
    await t.click(...p);
    await sleep(1000 * Number(opt("secs", 1.6)));
    await t.key("Escape");
    await t.mouse("mouseMoved", 1270, 10);
    await sleep(900);
    if (n === 0 || n === Number(opt("times", 5)) - 1) seen.push(await look());
  }
  await sleep(11_000);
  seen.push(await look());
  const f = (k, d = 0) => seen.map((s) => s[k].toFixed(d)).join(" → ");
  console.log(`${name.padEnd(26)} heap ${f("heap", 1)} MB | nodes ${f("nodes")} | listeners ${f("ears")} | contexts ${f("gl")} | body ${f("body")}${t.said.length ? ` | SAID ${[...new Set(t.said)].join(" / ").slice(0, 200)}` : ""}`);
  await t.close();
};
console.log("before → after 1 → after n → 11 s later");
const lanes = Number(opt("lanes", 3));
await Promise.all(Array.from({ length: lanes }, async () => { while (jobs.length) await one(jobs.shift()).catch((e) => console.log("failed", e.message)); }));
c.quit(); process.exit(0);
