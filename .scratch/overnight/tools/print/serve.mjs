/** dist/ with the print sheet of the moment linked in, so a change needs no build. */
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".avif": "image/avif", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4" };
const sheet = (name) => readFileSync(`src/styles/print/${name}.css`, "utf8").replace(/url\("\.\/([\w-]+\.svg)\?inline"\)/g, (_, f) => `url("data:image/svg+xml,${encodeURIComponent(readFileSync(`src/styles/print/${f}`, "utf8"))}")`);
createServer((q, r) => {
  const path = decodeURIComponent(q.url.split("?")[0]);
  if (path.startsWith("/__")) { r.setHeader("content-type", "text/css"); return r.end(sheet(path.slice(3))); }
  let file = "dist" + (path === "/" ? "/index.html" : path);
  const lost = !existsSync(file);
  if (lost) file = "dist/404.html";
  let body = readFileSync(file);
  if (file.endsWith(".html") && !/media="?print/.test(body)) body = String(body).replace(/<meta http-equiv[^>]*>/, "").replace("</body>", `<link rel=stylesheet media=print href=/__${lost || file.includes("404") ? "lost" : "sheet"}><script>addEventListener("load",()=>setTimeout(()=>{document.querySelector("link[media=print]").media="all"},250))</script></body>`);
  r.statusCode = lost ? 404 : 200;
  r.setHeader("content-type", TYPE[extname(file)] ?? "application/octet-stream");
  r.end(body);
}).listen(4450, "127.0.0.1");
