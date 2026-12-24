#!/usr/bin/env bun
/** Rest on a row until its scene plays, then click its words, as the hint asks.
 * Is there a scene afterwards, and does it take the hand?
 *   bun handover.mjs [row,row] [--rest 4500] [--url u] [--shot dir] */
import { writeFileSync } from "node:fs";
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const opt = (n, or) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const c = await chrome();
for (const row of (argv[0] && !argv[0].startsWith("--") ? argv[0] : "quilt").split(",")) {
  const t = await c.tab();
  await t.open(opt("url", "http://localhost:4392/"));
  const p = await t.js(`(()=>{const e=document.querySelector('li[data-entry="${row}"] > a + span');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
  const see = () => t.js(`(()=>{const e=document.elementFromPoint(innerWidth*.7,innerHeight*.35);const own=!e.closest('main,body > :not([aria-hidden])')||!!e.closest('[data-yours]');return{canvases:[...document.querySelectorAll('canvas')].filter(c=>!c.closest('[data-window]')&&c.width>400).length,yours:!!document.querySelector('[data-yours]'),under:e.tagName+(e.closest('[data-yours]')?' in the scene':''),y:scrollY}})()`);
  await t.mouse("mouseMoved", 1300, 30);
  await sleep(300);
  await t.mouse("mouseMoved", ...p);
  await sleep(Number(opt("rest", 4500)));
  const before = await see();
  await t.click(...p);
  await sleep(900);
  const after = await see();
  if (opt("shot")) { const { data } = await t.send("Page.captureScreenshot", { format: "jpeg", quality: 60 }); writeFileSync(`${opt("shot")}/${row}.jpg`, Buffer.from(data, "base64")); }
  console.log(row.padEnd(20), "resting", JSON.stringify(before), "| clicked", JSON.stringify(after), t.said.filter((s) => !/404|insights/.test(s)).join(" ").slice(0, 150));
  await t.close();
}
await c.quit?.();
process.exit(0);
