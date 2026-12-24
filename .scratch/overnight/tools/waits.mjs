#!/usr/bin/env bun
/** Calls that make the page wait for the graphics card, by act: canvas sizes set
 * after there is a context, and questions only the card can answer.
 *   bun waits.mjs [row,row] [--url u] [--cpu n] [--secs n] [--min ms] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const opt = (n, or) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const PATCH = `(()=>{window.__w=[];const note=(what,t)=>{const ms=performance.now()-t;if(ms>${opt("min", 2)})__w.push([Math.round(t-(window.__t0??0)),+ms.toFixed(1),what])};
const live=new WeakSet;const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){const t=performance.now();const g=get.call(this,k,...a);if(g&&/webgl/.test(k)){live.add(this);note('getContext',t)}return g};
for(const d of ['width','height']){const p=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,d);Object.defineProperty(HTMLCanvasElement.prototype,d,{...p,set(v){const t=performance.now();const was=p.get.call(this);p.set.call(this,v);if(live.has(this))note(d+' '+was+'>'+this[d],t)}})}
const P=WebGL2RenderingContext.prototype;for(const n of ['getProgramParameter','getShaderParameter','getUniformLocation','getUniformBlockIndex','getActiveUniform','getInternalformatParameter','checkFramebufferStatus','readPixels','getBufferSubData','getParameter','getExtension','useProgram','clientWaitSync','getError','finish','texImage2D','texSubImage2D','bufferData']){const was=P[n];P[n]=function(...a){const t=performance.now();const r=was.apply(this,a);note(n,t);return r}}})()`;
const c = await chrome();
const url = opt("url", "http://localhost:4392/");
const probe = await c.tab(); await probe.open(url);
const rows = argv[0] && !argv[0].startsWith("--") ? argv[0].split(",") : await probe.js(`[...document.querySelectorAll('li[data-acts] > a + span')].map(e=>e.parentElement.dataset.entry)`);
await probe.close();
for (const row of rows) {
  const t = await c.tab({ cpu: Number(opt("cpu", 1)) });
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: PATCH });
  await t.open(url);
  const p = await t.js(`(()=>{const e=document.querySelector('li[data-entry="${row}"] > a + span');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
  await sleep(1200); await t.js("__w.length=0;window.__t0=performance.now()");
  await t.click(...p); await sleep(1000 * Number(opt("secs", 2.5)));
  const w = await t.js("__w");
  const by = {}; for (const [, ms, what] of w) { const k = what.replace(/ .*/, ""); by[k] = (by[k] ?? 0) + ms; }
  console.log(row.padEnd(24), `${w.reduce((n, x) => n + x[1], 0).toFixed(0)} ms`, Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", "), "| worst", w.sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => `${x[2]} ${x[1]}@${x[0]}`).join(", "));
  await t.close();
}
c.quit(); process.exit(0);
