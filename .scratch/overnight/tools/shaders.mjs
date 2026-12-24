#!/usr/bin/env bun
/** Wake everything that draws, and ask after each shader and program whether it
 * built. Counts them too, so a scene that never started shows up as a zero.
 *   bun shaders.mjs [url] */
import { chrome, sleep } from "./cdp.mjs";
const url = process.argv[2] ?? "http://localhost:4392/";
const PATCH = `(()=>{${process.argv.includes("--no-webgpu") ? "Object.defineProperty(Navigator.prototype,'gpu',{get:()=>undefined});" : ""}window.__b={ok:0,bad:[]};const P=WebGL2RenderingContext.prototype;const c=P.compileShader,l=P.linkProgram;
P.compileShader=function(s){c.call(this,s);if(this.getShaderParameter(s,this.COMPILE_STATUS))__b.ok++;else if(!this.isContextLost())__b.bad.push(this.getShaderInfoLog(s))};
P.linkProgram=function(p){l.call(this,p);if(this.getProgramParameter(p,this.LINK_STATUS))__b.ok++;else if(!this.isContextLost())__b.bad.push('link '+this.getProgramInfoLog(p))};
if(window.GPUDevice){const m=GPUDevice.prototype.createShaderModule;GPUDevice.prototype.createShaderModule=function(d){const x=m.call(this,d);x.getCompilationInfo().then(i=>{const e=i.messages.filter(q=>q.type==='error');if(e.length)__b.bad.push('wgsl '+e[0].message);else __b.ok++});return x}}})()`;
const c = await chrome(["--enable-unsafe-webgpu"]);
const press = (sel, i = 0) => async (t) => {
  const p = await t.js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].at(${i});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+Math.min(40,r.width/2),r.top+r.height/2]})()`);
  await sleep(150);
  await t.click(...p);
};
const probe = await c.tab();
await probe.open(url);
const rows = await probe.js(`[...document.querySelectorAll('li[data-acts] > a + span')].map(e=>e.parentElement.dataset.entry)`);
await probe.close();
const only = process.argv[3]?.split(",");
const jobs = [
  ...rows.map((r) => [r, "", press(`li[data-entry="${r}"] > a + span`)]),
  ["toys", "", async (t) => { const p = await t.js(`(()=>{const e=[...document.querySelectorAll('h2')].at(-1);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return[r.left+8,r.top+r.height/2]})()`); await t.click(...p); }],
  ["the signature", "", press("h1")],
  ["what you ship", "", async (t) => { await t.js(`(()=>{const d=new DataTransfer();const c=document.createElement('canvas');c.width=c.height=300;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(50,50,200,200);return new Promise(r=>c.toBlob(b=>{d.items.add(new File([b],'a.png',{type:'image/png'}));document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));r()}))})()`); }],
  ["window", "", (t) => t.js("scrollTo(0,1e5)")],
  ["date", "", press("footer time")],
  ["curtain", "#bow", async () => {}],
  ["control room", "", async (t) => { const p = await t.js(`(()=>{const w=document.createTreeWalker(document.querySelector('main'),4);let n;while(n=w.nextNode()){const i=n.data.indexOf('monitoring');if(i>=0){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+10);const b=r.getBoundingClientRect();return[b.left+20,b.top+b.height/2]}}})()`); await t.click(...p); }],
  ["404 water", "nope", async () => {}],
];
const one = async ([name, path, go]) => {
  const t = await c.tab();
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: PATCH });
  await t.open(url + path);
  await go(t);
  await sleep(name === "404 water" ? 7000 : 3000);
  const r = await t.js("__b");
  const said = t.said.filter((s) => !/insights|status of 404/.test(s));
  console.log(name.padEnd(24), `${String(r.ok).padStart(3)} built`, r.bad.length ? `BROKEN ${JSON.stringify(r.bad).slice(0, 400)}` : "", said.length ? `SAID ${said.join(" ").slice(0, 200)}` : "");
  await t.close();
};
const now = jobs.filter(([n]) => !only || only.includes(n));
for (let i = 0; i < now.length; i += 3) await Promise.all(now.slice(i, i + 3).map(one));
c.quit();
process.exit(0);
