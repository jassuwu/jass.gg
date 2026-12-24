/**
 * EVERY OLD HOMEPAGE, BUILT AGAIN. Step one of three (see README.md here).
 *
 *   node scripts/rewind/build.mjs <workdir> [--jobs 3] [--ref main]
 *
 * Walks the history, keeps the commits that touched something the home page is
 * made of, and builds each one in a clone of its own under <workdir>. Nothing
 * is installed or written in this checkout. A build that takes longer than two
 * minutes is skipped, and after 45 minutes the hunt stops with what it has.
 *
 * Each clone is a real one, because the page asks git for its own date.
 */
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const [workdir, ...rest] = process.argv.slice(2);
if (!workdir) throw new Error("where to? node build.mjs <workdir>");
const flag = (name, or) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? or : rest[i + 1];
};
const JOBS = Number(flag("jobs", 3));
const REF = flag("ref", "main");
const ONE_MS = 120_000;
const ALL_MS = 45 * 60_000;

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();

/* What the home page is made of, and what lives in the same folders but never
   shows on it. */
const HOME =
  /src\/(pages\/index\.astro|layouts\/Layout|components\/|styles\/(global|fonts|reset)|constants|data\/|assets\/|intro|fonts\/.*woff2|last-touched|lib\/utils)/;
const ELSEWHERE = /giscus|posthog|analytics|blog|resume/i;

function candidates() {
  const out = [];
  let last = "";
  for (const sha of git("rev-list", "--reverse", "--date-order", REF).split(
    "\n",
  )) {
    const made = git("ls-tree", "-r", sha, "--", "src")
      .split("\n")
      .filter((l) => HOME.test(l) && !ELSEWHERE.test(l))
      .join("\n");
    if (made !== last) out.push(sha);
    last = made;
  }
  return out;
}

const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  LANG: "en_GB.UTF-8",
  TZ: "Asia/Kolkata",
  NODE_ENV: "production",
  ASTRO_TELEMETRY_DISABLED: "1",
  CI: "1",
};

async function build(sha, repo) {
  const id = sha.slice(0, 7);
  const dir = join(workdir, "src", id);
  const out = join(workdir, "dist", id);
  if (existsSync(join(out, "index.html"))) return "kept";
  rmSync(dir, { recursive: true, force: true });
  await run("git", ["clone", "-q", "-s", "-n", repo, dir]);
  await run("git", ["checkout", "-q", "--detach", sha], { cwd: dir });
  const by = Date.now() + ONE_MS;
  const step = (cmd, args) =>
    run(cmd, args, {
      cwd: dir,
      env,
      timeout: Math.max(1, by - Date.now()),
      killSignal: "SIGKILL",
      maxBuffer: 1 << 26,
    });
  const install = ["bun@1.3.14", "install", "--ignore-scripts"];
  try {
    await step("bunx", [...install, "--frozen-lockfile"]);
  } catch {
    /* A lockfile that never matched its package.json. The ranges will do. */
    await step("bunx", install);
  }
  await step("node", ["node_modules/astro/bin/astro.mjs", "build"]).catch(
    (e) =>
      existsSync(join(dir, "node_modules/astro/astro.js"))
        ? step("node", ["node_modules/astro/astro.js", "build"])
        : Promise.reject(e),
  );
  mkdirSync(join(workdir, "dist"), { recursive: true });
  const made = existsSync(join(dir, "dist/client"))
    ? join(dir, "dist/client")
    : join(dir, "dist");
  await run("cp", ["-cR", made, out]);
  rmSync(dir, { recursive: true, force: true });
  return "built";
}

const repo = resolve(
  git("rev-parse", "--path-format=absolute", "--git-common-dir"),
);
mkdirSync(workdir, { recursive: true });
const queue = candidates();
const log = [];
const t0 = Date.now();
console.log(`${queue.length} commits to try, ${JOBS} at a time`);
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    for (let sha; (sha = queue.shift());) {
      const from = Date.now();
      let how;
      if (from - t0 > ALL_MS) how = "out of time";
      else
        how = await build(sha, repo).catch(
          (e) => `failed: ${String(e.stderr || e.message).slice(-400)}`,
        );
      const row = {
        sha: sha.slice(0, 7),
        at: git("log", "-1", "--format=%cI", sha),
        how,
        s: Math.round((Date.now() - from) / 100) / 10,
      };
      log.push(row);
      console.log(row.sha, row.at, row.s + "s", how.split("\n").at(-1));
      log.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      writeFileSync(join(workdir, "builds.json"), JSON.stringify(log, null, 1));
    }
  }),
);
console.log(`done in ${Math.round((Date.now() - t0) / 1000)}s`);
