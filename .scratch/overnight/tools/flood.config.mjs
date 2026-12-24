// The flood track's dev server: the site's own config with hot reload off, so
// several people can edit and look at once without resetting each other's tank.
import base from "../../../astro.config.mjs";
export default {
  ...base,
  devToolbar: { enabled: false },
  vite: { ...base.vite, server: { ...base.vite?.server, hmr: false } },
};
