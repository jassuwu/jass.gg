# every old homepage

Three steps, all of them outside the repo until the last one writes.

1. `node scripts/rewind/build.mjs /tmp/rewind --jobs 1` builds each commit that
   changed the home page, in a temp directory. Two minutes each at most,
   forty-five in all.
2. `REWIND_HIDE='name|name' node scripts/rewind/serve.mjs /tmp/rewind --port 4444` serves each one as a
   single still file, with anything that should stay off the site swapped and
   blurred. `/sheet?only=chosen&from=0&n=6` lays several out for one screenshot.
   The shots go in `/tmp/rewind/shots/{wide,tall}-NN.png`, at 2x.
3. `node scripts/rewind/pack.mjs /tmp/rewind` cuts them into lines of text,
   keeps each line once, and writes `public/demos/rewind/` and
   `src/scripts/demos/rewind-pages.json`.

`chosen.json` is the versions that made it, oldest first. Look at every picture
before you commit it.
