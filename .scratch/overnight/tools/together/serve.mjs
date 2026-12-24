// Serves the readable build with probe.js in front of every page and the CSP
// line taken off. `POST /__slow {"scripts_demos":1500}` holds back whatever
// path contains the key, that many ms; `{}` lets go.
//   bun .scratch/overnight/tools/together/serve.mjs [port] [dir]
import { file, serve } from "bun";
const port = Number(process.argv[2] ?? 4434);
const dir = process.argv[3] ?? "/tmp/jassgg-together";
const here = import.meta.dir;
let slow = {};
const quilt = `${here}/../../../../src/scripts/demos/quilt/snapshot.svg`;
serve({
  port,
  hostname: "localhost",
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/__slow") return (slow = await req.json()), new Response("ok");
    for (const [key, ms] of Object.entries(slow))
      if (pathname.includes(key)) await Bun.sleep(ms);
    if (pathname.startsWith("/__")) return new Response(file(`${here}/${pathname.slice(3)}`));
    if (/^\/quilt\/.*\.svg$/.test(pathname)) return new Response(file(quilt));
    const path = pathname === "/" ? "/index.html" : pathname === "/404" ? "/404.html" : pathname;
    const f = file(dir + path);
    if (!(await f.exists())) return new Response("no", { status: 404 });
    if (!path.endsWith(".html")) return new Response(f);
    const html = (await f.text())
      .replace(/<meta http-equiv="content-security-policy"[^>]*>/i, "")
      .replace("<head>", '<head><script src="/__probe.js"></script>');
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
});
console.log(`http://localhost:${port}`);
