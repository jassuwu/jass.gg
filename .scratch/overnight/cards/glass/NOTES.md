What: `jass` cast in lime glass at the head of its own page, lit from behind, so its shadow over the intro is coloured light. Spectral path tracer in WebGL2 plus a photon pass for the caustic, on the site's own font outline and copy (read from `src/intro.ts`).
Re-render: kit server on 4493, open `/.scratch/overnight/cards/glass/card.html`, wait for the title `ready` (about 160s on the M4), then `node .scratch/overnight/cards/kit/develop.mjs .scratch/overnight/cards/shots/glass.png .scratch/overnight/cards/glass/card.jpg 90`.
Quick look: `?w=1200&spp=48&ph=60&name=glass-dev` (about 7s); `&p={"camEl":50}` overrides any value in `P`.
Cheats: a little lime fluorescence in the glass so the word holds at 300px, dispersion about 7x window glass, softboxes and lamp mostly flagged off the page so it stays near black.
Still weak: the white rim is even enough to look drawn, the lit intro text competes with the word at 300px, the j sits apart from "ass", and X's title pill covers the closer line.
