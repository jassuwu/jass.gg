#!/usr/bin/env bun
/** Every frame is held up for a while, as on a machine that can't keep up. Does
 * each act lower its resolution, and is the picture still right?
 *   bun slow.mjs <outdir> [row,row] [--hold 45] [--at 2600] [--url u] */
import { mkdirSync, writeFileSync } from "node:fs";
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const opt = (n, or) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const url = opt("url", "http://localhost:4392/");
mkdirSync(argv[0], { recursive: true });
const c = await chrome();
const names = argv[1] && !argv[1].startsWith("--") ? argv[1].split(",") : ["andrew-dictate", "better-splitwise", "skills", "quilt", "ass", "music-to-my-ai", "incomerank", "mojify", "liquid-glass-cursor", "toys"];
for (const row of names) {
  const t = await c.tab();
  await t.open(url);
  const q = row === "toys" ? "h2" : `li[data-entry="${row}"] > a + span`;
  const p = await t.js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(q)})].at(${row === "toys" ? -1 : 0});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0]??e.getBoundingClientRect();return[r.left+${row === "toys" ? 8 : 40},r.top+r.height/2]})()`);
  await sleep(300);
  await t.js(`(()=>{window.__s={};const see=()=>{for(const c of document.querySelectorAll('canvas')){if(c.closest('[data-window]'))continue;const i=c.__i??=Math.random();(__s[i]??=[]);const v=c.width+'x'+c.height;if(__s[i].at(-1)!==v)__s[i].push(v)}};
    (function f(){const t=performance.now();while(performance.now()-t<${Number(opt("hold", 45))});see();requestAnimationFrame(f)})()})()`);
  await t.click(...p);
  await sleep(Number(opt("at", 2600)));
  const { data } = await t.send("Page.captureScreenshot", { format: "jpeg", quality: 60 });
  writeFileSync(`${argv[0]}/${row}.jpg`, Buffer.from(data, "base64"));
  console.log(row.padEnd(22), JSON.stringify((await t.js("Object.values(__s)")).filter((v) => v.length)), t.said.filter((s) => !/404|insights/.test(s)).join(" ").slice(0, 200));
  await t.close();
}
c.quit();
process.exit(0);
