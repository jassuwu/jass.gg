#!/usr/bin/env bun
/**
 * Every act in Safari's and Firefox's engines (Playwright builds that were
 * already on this machine). Presses each handle, takes pictures, leaves with
 * Escape, and says what threw and whether the page came back.
 *   bun other.mjs <webkit|firefox|chromium> <out dir> [--phone] [--light] [--only a,b] [--url u] [--at 2,5]
 */
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const pw = (await import(join(homedir(), ".bun/install/cache/playwright-core@1.66.1@@@1/index.mjs")));
const argv = process.argv.slice(2);
const has = (n) => argv.includes(`--${n}`);
const opt = (n, or) => (has(n) ? argv[argv.indexOf(`--${n}`) + 1] : or);
const [engine, out] = argv;
mkdirSync(out, { recursive: true });
const url = opt("url", "http://localhost:4392/");
const at = opt("at", "1.5,4").split(",").map(Number);
const browser = await pw[engine].launch({ headless: !has("head"), ...(process.env.FF_HOME && engine === "firefox" ? { env: { ...process.env, HOME: process.env.FF_HOME } } : {}) });
const context = await browser.newContext(has("phone")
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(engine === "firefox" ? {} : { isMobile: true }), colorScheme: has("light") ? "light" : "dark" }
  : { viewport: { width: 1280, height: 800 }, colorScheme: has("light") ? "light" : "dark" });
const HANDLES = {
  agents: "text=scared by my agents",
};
const visit = async () => {
  const page = await context.newPage();
  const said = [];
  page.on("pageerror", (e) => said.push(`THROWN ${e.message.slice(0, 300)}`));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && !/_vercel|insights/.test(m.text() + (m.location()?.url ?? "")) && said.push(`${m.type()} ${m.text().slice(0, 300)}`));
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  return { page, said };
};
const { page, said } = await visit();
const handles = await page.evaluate(() => {
  const seen = [];
  [...document.querySelectorAll('[role="button"], [data-acts]')].filter((e) => !e.querySelector('[role="button"]')).forEach((e, i) => {
    e.dataset.probe = String(i);
    const row = e.closest("li[data-entry]")?.dataset.entry;
    seen.push([String(i), row ?? e.textContent.trim().slice(0, 24).replace(/\W+/g, "-")]);
  });
  return seen;
});
const facts = await page.evaluate(() => ({ gl2: !!document.createElement("canvas").getContext("webgl2"), rvfc: "requestVideoFrameCallback" in HTMLVideoElement.prototype, h264: document.createElement("video").canPlayType('video/mp4; codecs="avc1.640028"'), av1: document.createElement("video").canPlayType('video/mp4; codecs="av01.0.05M.08"'), overflow: document.documentElement.scrollWidth - innerWidth }));
console.log(engine, JSON.stringify(facts), said.length ? said : "quiet on load");
await page.screenshot({ path: join(out, `00-page.png`) });
await page.close();
const only = opt("only", "")?.split(",").filter(Boolean);
const t0 = Date.now();
for (const [i, name] of handles) {
  if (only.length && !only.includes(name)) continue;
  const { page, said } = await visit();
  const line = [name.padEnd(26)];
  try {
    await page.evaluate((i) => {
      [...document.querySelectorAll('[role="button"], [data-acts]')].filter((e) => !e.querySelector('[role="button"]')).forEach((e, n) => (e.dataset.probe = String(n)));
      document.querySelector(`[data-probe="${i}"]`).scrollIntoView({ block: "center" });
    }, i);
    const was = await page.evaluate(() => ({ kids: document.body.children.length, text: document.querySelector("main").innerText.length, y: scrollY }));
    const box = await page.evaluate((i) => { const r = document.querySelector(`[data-probe="${i}"]`).getClientRects()[0]; return { x: r.left + Math.min(30, r.width / 2), y: r.top + r.height / 2 }; }, i);
    await page.waitForTimeout(250);
    if (has("phone") && engine !== "firefox") await page.touchscreen.tap(box.x, box.y);
    else { await page.mouse.move(box.x, box.y); await page.waitForTimeout(60); await page.mouse.click(box.x, box.y); }
    await page.evaluate(() => { window.__f = []; let l = performance.now(); (function f(n) { __f.push(n - l); l = n; requestAnimationFrame(f); })(l); });
    let from = 0;
    for (const t of at) {
      await page.waitForTimeout(1000 * (t - from));
      from = t;
      await page.screenshot({ path: join(out, `${name}-${t}.png`), timeout: 8000 }).catch((e) => said.push(`no picture: ${e.message.slice(0, 80)}`));
    }
    const frames = await page.evaluate(() => { const f = (window.__f ?? []).slice(2).sort((a, b) => a - b); return f.length ? [f[f.length >> 1], f[Math.floor(f.length * 0.95)]].map((n) => n.toFixed(0)) : []; });
    const busy = await page.evaluate(() => document.body.children.length);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1100);
    const now = await page.evaluate(() => ({ kids: document.body.children.length, text: document.querySelector("main").innerText.length, y: scrollY, canv: document.querySelectorAll("body > canvas").length }));
    line.push(`act +${busy - was.kids}`, `back ${now.kids - was.kids === 0 && Math.abs(now.text - was.text) < 3 ? "ok" : `NOT WHOLE ${JSON.stringify([was, now])}`}`, `frame ${frames.join("/")} ms`);
  } catch (e) {
    line.push(`FAILED ${e.message.slice(0, 160)}`);
  }
  console.log(line.join(" | "), said.length ? `\n    ${[...new Set(said)].join("\n    ")}` : "");
  await page.close().catch(() => {});
}
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
await browser.close();
