#!/usr/bin/env bun
/** The first click of a visit, in a browser that has not made a sound yet: how
 * long until the page answers it (what INP counts) and how long it is stuck.
 * Then a sound: does it reach the speakers, and when.
 *   bun click.mjs [url] [--cpu n] [--rows]   --rows presses every row instead */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const url = argv.find((a) => a.startsWith("http")) ?? "http://localhost:4392/";
const cpu = argv.includes("--cpu") ? Number(argv[argv.indexOf("--cpu") + 1]) : 1;
const phone = argv.includes("--phone");
const WATCH = `(()=>{window.__c={ev:[],lt:[]};new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.interactionId)__c.ev.push([e.name,Math.round(e.duration)])}).observe({type:'event',durationThreshold:16});
  new PerformanceObserver(l=>{for(const e of l.getEntries())__c.lt.push([Math.round(e.startTime-__c.t0),Math.round(e.duration)])}).observe({type:'longtask'});__c.t0=performance.now()})()`;
const first = async (row) => {
  const c = await chrome(["--autoplay-policy=document-user-activation-required"]);
  const t = await c.tab({ cpu, phone, w: phone ? 390 : 1440, h: phone ? 844 : 900 });
  await t.open(url);
  const p = row
    ? await t.js(`(()=>{const e=document.querySelector('li[data-entry="${row}"] > a + span');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`)
    : [phone ? 200 : 1300, 200];
  await sleep(400);
  await t.js(WATCH);
  if (phone && t.tap) await t.tap(...p);
  else {
    if (row) { await t.mouse("mouseMoved", ...p); await sleep(300); }
    await t.click(...p);
  }
  await sleep(2200);
  const r = await t.js("__c");
  const worst = Math.max(0, ...r.ev.map((e) => e[1]));
  console.log((row ?? "blank paper").padEnd(24), `answers in ${String(worst).padStart(4)} ms | stuck ${JSON.stringify(r.lt)}${t.said.some((s) => !/insights|status of 404/.test(s)) ? ` | SAID ${[...new Set(t.said.filter((s) => !/insights|status of 404/.test(s)))].join(" / ").slice(0, 160)}` : ""}`);
  c.quit();
};
if (argv.includes("--rows")) {
  const c = await chrome(); const t = await c.tab(); await t.open(url);
  const rows = await t.js(`[...document.querySelectorAll('li[data-entry] > a + span')].map(e=>e.parentElement.dataset.entry)`);
  c.quit();
  /* Two at a time: a third of a minute instead of a whole one. */
  for (let i = 0; i < rows.length; i += 2) await Promise.all(rows.slice(i, i + 2).map(first));
} else { await first(); await first("savemefrom"); }
process.exit(0);
