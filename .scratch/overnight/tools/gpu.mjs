#!/usr/bin/env bun
/** What a frame of each act costs the graphics card, in ms, and at what size.
 * A weak laptop card is about ten times slower than an M-series one.
 *   bun gpu.mjs [row,row] [--dwell] [--url u] [--secs n] [--w n --h n --dpr n] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const opt = (n, or) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = opt("url", "http://localhost:4392/");
const PATCH = `(()=>{const get=HTMLCanvasElement.prototype.getContext;window.__g=[];
HTMLCanvasElement.prototype.getContext=function(k,...a){const gl=get.call(this,k,...a);if(!gl||!/webgl/.test(k)||gl.__m)return gl;gl.__m=1;
const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');if(!ext)return gl;const rec={c:this,ms:[],draws:0};__g.push(rec);let q=null,waiting=[],own=false;
const bq=gl.beginQuery.bind(gl),eq=gl.endQuery.bind(gl);
gl.beginQuery=(t,x)=>{if(t===ext.TIME_ELAPSED_EXT){if(q){eq(t);gl.deleteQuery(q);q=null}own=true}return bq(t,x)};gl.endQuery=t=>{if(t===ext.TIME_ELAPSED_EXT)own=false;return eq(t)};
const open=()=>{rec.draws++;if(q||own)return;q=gl.createQuery();bq(ext.TIME_ELAPSED_EXT,q);const mine=q;queueMicrotask(()=>{if(q!==mine)return;eq(ext.TIME_ELAPSED_EXT);q=null;waiting.push([mine,performance.now()]);
 while(waiting.length&&gl.getQueryParameter(waiting[0][0],gl.QUERY_RESULT_AVAILABLE)){const [w,at]=waiting.shift();if(!gl.getParameter(ext.GPU_DISJOINT_EXT))rec.ms.push([at,gl.getQueryParameter(w,gl.QUERY_RESULT)/1e6]);gl.deleteQuery(w)}})};
for(const n of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){const was=gl[n].bind(gl);gl[n]=(...x)=>{open();return was(...x)}}
return gl}})()`;
const c = await chrome();
const o = { w: Number(opt("w", 1440)), h: Number(opt("h", 900)), dpr: Number(opt("dpr", 2)) };
const probe = await c.tab(o);
await probe.open(url);
const rows = argv[0] && !argv[0].startsWith("--") ? argv[0].split(",") : await probe.js(`[...document.querySelectorAll('li[data-acts] > a + span')].map(e=>e.parentElement.dataset.entry)`);
await probe.close();
for (const row of rows) {
  const t = await c.tab(o);
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: PATCH });
  await t.open(url);
  const p = await t.js(`(()=>{const e=document.querySelector(${JSON.stringify(row.includes(" ") || row.includes("[") ? row : `li[data-entry="${row}"] > a + span`)});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
  await sleep(300);
  await t.js("window.__t0=performance.now()");
  if (argv.includes("--dwell")) await t.mouse("mouseMoved", ...p); else await t.click(...p);
  const secs = Number(opt("secs", 3.5));
  for (let i = 0; i < 6; i++) { await sleep((secs * 1000) / 6); if (argv.includes("--stir")) await t.mouse("mouseMoved", p[0] + i * 60, p[1] - i * 25); }
  const got = await t.js(`__g.map(g=>{const m=g.ms.filter(x=>x[0]>__t0).map(x=>x[1]).sort((a,b)=>a-b);return{size:g.c.width+'x'+g.c.height,n:m.length,p10:m[Math.floor(m.length*.1)],p50:m[m.length>>1],p95:m[Math.floor(m.length*.95)]}}).filter(g=>g.n>5)`);
  console.log(row.padEnd(24), got.map((g) => `${g.size.padEnd(10)} ${g.p50.toFixed(2)} ms (alone ${g.p10.toFixed(2)}), worst ${g.p95.toFixed(1)} (${g.n})`).join(" | ") || "no webgl, or its own timer");
  await t.close();
}
c.quit();
process.exit(0);
