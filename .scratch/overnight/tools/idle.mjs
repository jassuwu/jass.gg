#!/usr/bin/env bun
/** What the page costs when nobody touches it: main thread ms per second, frames drawn, memory.
 *   bun idle.mjs [--scroll] [--h 900] [--secs 6] [--phone] [--url u] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const c = await chrome();
const t = await c.tab({ h: Number(opt("h", 900)), ...(has("phone") ? { w: 390, h: 844, dpr: 3, phone: true } : {}) });
await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__d=0;window.__raf=0;const r=requestAnimationFrame;window.requestAnimationFrame=(f)=>r((n)=>{__raf++;f(n)});for(const P of [WebGL2RenderingContext.prototype])for(const k of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){const w=P[k];P[k]=function(...a){__d++;return w.apply(this,a)}}` });
await t.open(opt("url", "http://localhost:4392/"), 6000);
if (has("scroll")) { await t.js(`scrollTo({top:1e6,behavior:'instant'})`); await sleep(4000); }
const m = async () => Object.fromEntries((await t.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
const a = await m(); const x = await t.js("[__raf,__d]");
const s = Number(opt("secs", 6)); await sleep(s * 1000);
const b = await m(); const y = await t.js("[__raf,__d]");
await t.js("gc()"); const h = await t.js("performance.memory.usedJSHeapSize");
console.log(`per second: main ${(((b.TaskDuration - a.TaskDuration) * 1000) / s).toFixed(1)} ms, script ${(((b.ScriptDuration - a.ScriptDuration) * 1000) / s).toFixed(1)} ms, style+layout ${(((b.RecalcStyleDuration + b.LayoutDuration - a.RecalcStyleDuration - a.LayoutDuration) * 1000) / s).toFixed(1)} ms, rAF ${((y[0] - x[0]) / s).toFixed(1)}, draws ${((y[1] - x[1]) / s).toFixed(1)} | heap ${(h / 1048576).toFixed(1)} MB, ${b.Nodes} nodes, ${b.JSEventListeners} listeners`);
c.quit(); process.exit(0);
