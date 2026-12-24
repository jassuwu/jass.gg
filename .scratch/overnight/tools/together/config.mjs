// The site's own build, readable, for watching the acts share one page: nothing
// minified, every chunk named after its file, and the friend's private counters
// on `window`. Built into /tmp, never into dist.
import base from "../../../../astro.config.mjs";

const open = {
  name: "open-the-friend",
  enforce: "pre",
  transform(code, id) {
    if (id.endsWith("/src/scripts/friend.ts"))
      return `${code}\nglobalThis.__friend = () => ({ occupied, outs: outs.length, loose: loose?.getAttribute?.("data-entry") ?? (loose ? "other" : null), downAt, outAt });`;
    /* Who the curtain call thinks the reader has met. */
    if (id.endsWith("/src/scripts/demos/curtain-call.ts"))
      return code.replace("new Set<string>()", "(globalThis.__met = new Set<string>())");
    if (id.endsWith("/src/scripts/sound.ts"))
      return `${code}\nglobalThis.__sound = () => ({ state: ctx?.state, live: !!live });`;
  },
};
const named = (c) => {
  const id = c.facadeModuleId ?? c.moduleIds?.at(-1) ?? c.name;
  return `_astro/${id.replace(/\?.*/, "").replace(/^.*\/(src|node_modules)\//, "").replace(/[^\w.-]+/g, "_")}.js`;
};
const build = {
  minify: false,
  rolldownOptions: { output: { chunkFileNames: named, entryFileNames: named } },
};
export default {
  ...base,
  outDir: process.env.TOGETHER_OUT ?? "/tmp/jassgg-together",
  vite: {
    ...base.vite,
    plugins: [...base.vite.plugins, open],
    build,
    environments: { client: { build } },
  },
};
