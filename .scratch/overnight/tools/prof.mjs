#!/usr/bin/env bun
/** Where the main thread goes while a mouse rests on (or presses) a row.
 *   bun prof.mjs <row> [--press] [--secs 3] [--cpu n] [--from ms --to ms] */
import { chrome, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const c = await chrome();
const t = await c.tab({ cpu: Number(opt("cpu", 1)) });
await t.open(opt("url", "http://localhost:4392/"));
const p = await t.js(`(()=>{const e=document.querySelector(${JSON.stringify(argv[0].includes(" ") || argv[0].includes("[") ? argv[0] : `li[data-entry="${argv[0]}"] > a + span`)});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return[r.left+40,r.top+r.height/2]})()`);
await t.mouse("mouseMoved", 1300, 30);
await sleep(300);
await t.send("Profiler.enable");
await t.send("Profiler.setSamplingInterval", { interval: 250 });
await t.send("Profiler.start");
if (has("press")) await t.click(...p); else await t.mouse("mouseMoved", ...p);
await sleep(1000 * Number(opt("secs", 3)));
const { profile } = await t.send("Profiler.stop");
const at = new Map(profile.nodes.map((n) => [n.id, n]));
for (const n of profile.nodes) for (const k of n.children ?? []) at.get(k).up = n;
const self = new Map(), total = new Map();
const [a, b] = [Number(opt("from", 0)) * 1000, Number(opt("to", 1e9)) * 1000];
let when = 0;
const gaps = [];
let run = null;
profile.samples.forEach((id, i) => {
  const dt = profile.timeDeltas[i]; when += dt;
  const n = at.get(id), name = n.callFrame.functionName;
  const idle = name === "(idle)" || name === "(program)";
  if (!idle) { run ??= { at: when, ms: 0, fn: new Map() }; run.ms += dt / 1000; run.last = when; }
  else if (run && when - run.last > 3000) { if (run.ms > 25) gaps.push(run); run = null; }
  if (when < a || when > b || idle) return;
  const key = (n) => `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber + 1}:${n.callFrame.columnNumber}`;
  self.set(key(n), (self.get(key(n)) ?? 0) + dt / 1000);
  if (run) run.fn.set(key(n), (run.fn.get(key(n)) ?? 0) + dt / 1000);
  const seen = new Set();
  for (let m = n; m; m = m.up) { const k = key(m); if (!seen.has(k)) { seen.add(k); total.set(k, (total.get(k) ?? 0) + dt / 1000); } }
});
const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms ${k}`).join("\n");
console.log("busy stretches:"); for (const g of gaps) console.log(`  at ${(g.at / 1000).toFixed(0)} ms for ${g.ms.toFixed(0)} ms: ${[...g.fn].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(" | ")}`);
console.log("self:\n" + top(self, 14)); console.log("total:\n" + top(total, 16));
c.quit(); process.exit(0);
