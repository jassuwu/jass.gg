#!/usr/bin/env bun
/** Is there sound at the very end of the chain, and from when? Taps whatever is
 * wired to the speakers. Cold: the first gesture of the visit is the press.
 *   bun heard.mjs <webkit|chromium> [url] [row,row] */
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const [engine = "chromium", url = "http://localhost:4392/", only = "savemefrom,music-to-my-ai,ass,quilt"] = process.argv.slice(2);
const TAP = `(()=>{const C=window.AudioContext;const was=AudioNode.prototype.connect;window.__h={t0:0,peaks:[],ctx:[]};
  AudioNode.prototype.connect=function(to,...a){if(to===this.context.destination&&!this.__t&&this.context instanceof C){this.__t=1;const n=this.context.createAnalyser();n.fftSize=2048;was.call(this,n);const b=new Float32Array(2048);const c=this.context;__h.ctx.push(c);
    setInterval(()=>{n.getFloatTimeDomainData(b);let m=0;for(const v of b)m=Math.max(m,Math.abs(v));__h.peaks.push([Math.round(performance.now()-__h.t0),+m.toFixed(3),c.state,c.sinkId===undefined?'-':typeof c.sinkId==='object'?'none':'speakers'])},100)}return was.call(this,to,...a)}})()`;
const root = join(homedir(), ".bun/install/cache");
const pw = await import(join(root, readdirSync(root).filter((d) => d.startsWith("playwright-core@")).sort().at(-1), "index.mjs"));
const ms = join(homedir(), "Library/Caches/ms-playwright");
const tools = join(homedir(), ".t3/tools/chrome-headless-shell");
const exe = engine === "webkit" ? join(ms, "webkit-2413/pw_run.sh") : readdirSync(tools, { recursive: true }).map((f) => join(tools, String(f))).find((f) => f.endsWith("/chrome-headless-shell") && !f.includes(".app/"));
for (const row of only.split(",")) {
  const b = await pw[engine].launch({ executablePath: exe, ...(engine === "chromium" ? { args: ["--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] } : {}) });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.on("console", (m) => /error|warn/.test(m.type()) && !/vercel/.test(m.text() + m.location().url) && console.log("  said:", m.text().slice(0, 200)));
  p.on("pageerror", (e) => console.log("  threw:", String(e).slice(0, 300)));
  await p.addInitScript(TAP);
  await p.goto(url, { waitUntil: "load" });
  const h = p.locator(`li[data-entry="${row}"] > a + span`).first();
  await h.scrollIntoViewIfNeeded();
  const r = await h.evaluate((e) => { const r = e.getClientRects()[0]; return [r.left + 40, r.top + r.height / 2]; });
  await p.mouse.move(...r);
  if (process.env.ARMED) await p.waitForFunction((n) => document.querySelector(`li[data-entry="${n}"][data-acts]`), row);
  await p.waitForTimeout(Number(process.env.HOVER ?? 0));
  await p.evaluate(() => (__h.t0 = performance.now()));
  await p.mouse.click(...r);
  await p.waitForTimeout(Number(process.env.WAIT ?? 3500));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  const got = await p.evaluate(() => __h.peaks);
  const on = got.find((x) => x[1] > 0.002), live = got.find((x) => x[3] !== "none" && x[2] === "running");
  console.log(engine.padEnd(9), row.padEnd(16), got.length ? `sound from ${on?.[0] ?? "never"} ms, on the speakers from ${live?.[0] ?? "never"} ms, loudest ${Math.max(...got.map((x) => x[1]))}, ends ${got.at(-1)?.slice(2)}` : "nothing was ever wired up");
  await b.close();
}
process.exit(0);
