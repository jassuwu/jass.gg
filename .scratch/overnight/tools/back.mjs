#!/usr/bin/env bun
/** Press back: does the page come out of memory, or is it loaded again? With
 * nothing touched, and after a scene has played. */
import { chrome, sleep } from "./cdp.mjs";
const url = process.argv[2] ?? "http://localhost:4392/";
const c = await chrome(["--enable-features=BackForwardCache"]);
for (const row of process.argv[3]?.split(",") ?? [null, "savemefrom", "quilt", "music-to-my-ai"]) {
  const said = [];
  const t = await c.tab({ hear: (m, e) => m === "Page.backForwardCacheNotUsed" && said.push(...e.notRestoredExplanations.map((x) => `${x.type}:${x.reason}`)) });
  await t.open(url);
  await sleep(500);
  if (row) {
    const p = await t.js(`(()=>{const e=document.querySelector('li[data-entry="${row}"] > a + span');e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
    await t.click(...p);
    await sleep(2500);
    await t.key("Escape");
    await sleep(600);
  }
  await t.js("window.__mine=1");
  await t.send("Page.navigate", { url: url + "llms.txt" });
  await sleep(700);
  await t.js("history.back()").catch(() => {});
  await sleep(900);
  const [kept, why] = await t.js("[!!window.__mine, JSON.stringify(performance.getEntriesByType('navigation')[0]?.notRestoredReasons)]");
  console.log((row ?? "untouched").padEnd(16), kept ? "from memory, at once" : `loaded again: ${said.join(" ") || why}`);
  await t.close();
}
c.quit();
process.exit(0);
