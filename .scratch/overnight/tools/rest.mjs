#!/usr/bin/env bun
/**
 * A mouse stops on each row (or presses it): how long until something shows,
 * what it downloads, and how long the page is stuck while it gets there.
 *   bun rest.mjs [--press] [--only a,b] [--cpu 4] [--secs 4] [--url u]
 */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = opt("url", "http://localhost:4392/");
const c = await chrome();
const HANDLES = `[...document.querySelectorAll('li[data-entry] > a + span')]`;
const probe = await c.tab();
await probe.open(url);
const names = (await probe.js(`${HANDLES}.map(e=>e.parentElement.dataset.entry)`)).filter((n) => !opt("only") || opt("only").split(",").includes(n));
await probe.close();
for (const name of names) {
  const t = await c.tab({ cpu: Number(opt("cpu", 1)) });
  await t.open(url);
  await t.mouse("mouseMoved", 1300, 30);
  const p = await t.js(`(()=>{const e=${HANDLES}.find(e=>e.parentElement.dataset.entry==='${name}');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];
    window.__r={long:[],show:0,t0:performance.now(),f:[]};
    new PerformanceObserver(l=>{for(const e of l.getEntries())__r.long.push([Math.round(e.startTime-__r.t0),Math.round(e.duration)])}).observe({type:'longtask'});
    let l=performance.now();(function f(n){__r.f.push(n-l);l=n;requestAnimationFrame(f)})(l);
    return [r.left+40,r.top+r.height/2]})()`);
  await sleep(250);
  await t.js(`(()=>{__r.t0=performance.now();__r.long=[];__r.f=[];const was=new Set(document.body.querySelectorAll('*'));
    new MutationObserver((m,o)=>{for(const r of m)for(const n of r.addedNodes)if(n.nodeType===1&&!was.has(n)&&(n.matches?.('canvas,video,img')||n.querySelector?.('canvas,video,img'))){__r.show=performance.now()-__r.t0;o.disconnect();return}}).observe(document.body,{childList:true,subtree:true})})()`);
  const n0 = t.reqs.size;
  if (has("press")) await t.click(...p);
  else await t.mouse("mouseMoved", ...p);
  await sleep(1000 * Number(opt("secs", 3)));
  const r = await t.js(`(()=>{const f=__r.f.slice(1).sort((a,b)=>a-b);return{show:Math.round(__r.show),long:__r.long,p50:f[f.length>>1],p95:f[Math.floor(f.length*.95)],max:f.at(-1)}})()`);
  const got = [...t.reqs.values()].slice(n0);
  console.log(name.padEnd(24), `shows ${String(r.show).padStart(5)} ms | stuck ${JSON.stringify(r.long).padEnd(44)} | frames ${r.p50.toFixed(1)}/${r.p95.toFixed(1)}/${r.max.toFixed(0)} | ${(got.reduce((n, g) => n + g.bytes, 0) / 1024).toFixed(0)} KB in ${got.length}${t.said.some((s) => !/insights|status of 404/.test(s)) ? ` | SAID ${[...new Set(t.said.filter((s) => !/insights|status of 404/.test(s)))].join(" / ").slice(0, 200)}` : ""}`);
  await t.close();
}
c.quit();
process.exit(0);
