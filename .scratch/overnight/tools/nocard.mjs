#!/usr/bin/env bun
/** The site as a machine without a graphics card gets it: every context asked
 * for with `failIfMajorPerformanceCaveat` is refused, which is what Chrome does.
 * Which rows retire, which play a plain form, does the click after a dwell
 * play, is the stage free afterwards, does the 404 still flood?
 *   bun nocard.mjs [--url u] [--only a,b] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const opt = (n, or) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = opt("url", "http://localhost:4392/");
const c = await chrome();
const refuse = `(()=>{const g=HTMLCanvasElement.prototype.getContext;window.__asked=[];HTMLCanvasElement.prototype.getContext=function(k,o){if(/webgl/.test(k)){const no=!!o?.failIfMajorPerformanceCaveat;__asked.push(no?'refused':'GIVEN');if(no)return null}return g.call(this,k,o)};Object.defineProperty(navigator,'gpu',{value:undefined})})()`;
const open = async (at) => { const t = await c.tab(); await t.send("Page.addScriptToEvaluateOnNewDocument", { source: refuse }); await t.open(at); return t; };
const errs = (t) => t.said.filter((s) => !/404|insights|quilt/.test(s)).join(" ").slice(0, 160);
const things = `[...document.body.children].filter(e=>e.getAttribute('aria-hidden')==='true'&&!e.closest('main')).map(e=>e.tagName).join()`;
const rows = opt("only", "andrew-dictate,better-splitwise,skills,quilt,ass,music-to-my-ai,incomerank,mojify,liquid-glass-cursor,savemefrom").split(",");
await Promise.all([0, 1].map(async (lane) => {
  for (const row of rows.filter((_, i) => i % 2 === lane)) {
    const t = await open(url);
    const p = await t.js(`(()=>{const e=document.querySelector('li[data-entry="${row}"] > a + span');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
    await t.mouse("mouseMoved", 1300, 30); await sleep(200);
    await t.mouse("mouseMoved", ...p); await sleep(2200);
    const rest = await t.js(things);
    await t.click(...p); await sleep(900);
    const after = await t.js(things);
    const acts = await t.js(`document.querySelector('li[data-entry="${row}"]').hasAttribute('data-acts')`);
    await t.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" }); await sleep(400);
    /* The stage is free if the film of the keyboard can have it. */
    const q = await t.js(`(()=>{const e=document.querySelector('li[data-entry="aula-f75-max-playground"] > a + span');const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
    await t.click(...q); await sleep(1500);
    const free = await t.js(`!!document.querySelector('video')?.isConnected`);
    console.log(row.padEnd(20), "resting:", rest || "-", "| clicked:", after || "-", "| still a button:", acts, "| stage free after:", free, "|", await t.js("[...new Set(__asked)].join()"), errs(t));
    await t.close();
  }
}));
if (!opt("only")) {
  const t = await open(url);
  await t.js("scrollTo(0,1e6)"); await sleep(2500);
  console.log("footer window        ", JSON.stringify(await t.js(`(()=>{const b=document.querySelector('[data-window]');return{height:b.getBoundingClientRect().height,button:!!b.querySelector('button:not([hidden])'),canvas:!!b.querySelector('canvas')}})()`)), errs(t));
  await t.js("scrollTo(0,0)"); await sleep(300);
  const n = await t.js(`(()=>{const r=document.querySelector('h1').getBoundingClientRect();return[r.left+30,r.top+r.height/2]})()`);
  await t.click(...n); const seen = [];
  for (let i = 0; i < 12; i++) { await sleep(120); seen.push(await t.js(`document.querySelector('h1 .signing, h1.signing, .signing') ? 1 : 0`)); }
  console.log("the name, pressed     signing over 1.4 s:", seen.join(""), errs(t));
  const f = await open(new URL("/nope#flood", url).href); await sleep(5000);
  console.log("404                  ", JSON.stringify(await f.js(`[...document.querySelectorAll('canvas')].map(c=>c.width+'x'+c.height)`)), errs(f));
}
await c.quit?.();
process.exit(0);
