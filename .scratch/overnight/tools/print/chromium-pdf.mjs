/**
 * Print a page the way Chromium would, to a PDF, at a chosen paper and margin.
 *
 *   node chromium-pdf.mjs <url> <out-prefix> [a4,letter] [css,default,wide]
 *
 * It borrows the headless Chromium another project already left in
 * ~/Library/Caches/ms-playwright, over its own debugging socket. Nothing is
 * installed, and nothing in the site depends on this file.
 *
 *   css      the page's own @page rules win (Chrome's "Default" margins)
 *   default  as if @page margins were ignored: 10 mm all round
 *   wide     the same with half an inch
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const [url, out, papers = "a4,letter", margins = "css"] = process.argv.slice(2);
const PAPER = { a4: [210, 297], letter: [215.9, 279.4] };
const MARGIN = { css: 0, default: 10, wide: 12.7 };
const cache = join(homedir(), "Library/Caches/ms-playwright");
const build = readdirSync(cache)
  .filter((d) => d.startsWith("chromium_headless_shell"))
  .sort()
  .at(-1);
const dir = join(cache, build);
const bin = readdirSync(dir, { recursive: true })
  .map(String)
  .find((f) => /(^|\/)(chrome-)?headless[-_]shell$/.test(f));
const home = mkdtempSync(join(tmpdir(), "print-"));
const child = spawn(
  join(dir, bin),
  ["--remote-debugging-port=0", `--user-data-dir=${home}`, "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] },
);
try {
  const ws = await new Promise((ok, no) => {
    let seen = "";
    child.stderr.on("data", (d) => {
      seen += d;
      const m = seen.match(/ws:\/\/\S+/);
      if (m) ok(m[0]);
    });
    child.on("exit", () => no(new Error(seen)));
  });
  const socket = new WebSocket(ws);
  await new Promise((ok) => (socket.onopen = ok));
  let id = 0;
  const waiting = new Map();
  const events = [];
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const [ok, no] = waiting.get(m.id);
      if (m.error) no(new Error(JSON.stringify(m.error)));
      else ok(m.result);
    } else events.push(m);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, no) => {
      waiting.set(++id, [ok, no]);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const tab = (method, params) => send(method, params, sessionId);
  await tab("Page.enable");
  await tab("Runtime.enable");
  await tab("Page.navigate", { url });
  while (!events.some((e) => e.method === "Page.loadEventFired"))
    await new Promise((ok) => setTimeout(ok, 30));
  await new Promise((ok) => setTimeout(ok, Number(process.env.WAIT ?? 900)));
  for (const paper of papers.split(","))
    for (const margin of margins.split(",")) {
      const [w, h] = PAPER[paper];
      const m = MARGIN[margin] / 25.4;
      if (margin !== "css")
        await tab("Runtime.evaluate", {
          expression: `document.head.insertAdjacentHTML("beforeend","<style id=forced>@page{margin:${MARGIN[margin]}mm !important}</style>")`,
        });
      const { data } = await tab("Page.printToPDF", {
        paperWidth: w / 25.4,
        paperHeight: h / 25.4,
        marginTop: m,
        marginBottom: m,
        marginLeft: m,
        marginRight: m,
        printBackground: false,
      });
      await tab("Runtime.evaluate", {
        expression: `document.querySelector("#forced")?.remove()`,
      });
      const name = `${out}-${paper}${margin === "css" ? "" : `-${margin}`}.pdf`;
      writeFileSync(name, Buffer.from(data, "base64"));
      console.log(name);
    }
  socket.close();
} finally {
  child.kill();
  await new Promise((ok) => setTimeout(ok, 150));
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
