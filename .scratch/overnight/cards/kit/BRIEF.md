# The card

`/og.jpg` is what a chat window shows when someone pastes jass.gg. For most
people it is the first thing they ever see of the site. The job: a stranger in
a group chat stops scrolling and clicks, because the picture is beautiful and
they want to know what it is.

Read first: `.scratch/overnight/BRIEF.md` (hard lines, taste rulings) and the
Colour and Type sections of `CONTEXT.md`.

- **It is an object, photographed.** Macro lens, real light, depth of field,
  material. Not a layout, not a gradient poster, not a logo on black: the plain
  wordmark on black is what we are replacing.
- jass's best card ever was a tilted, grainy photograph of his screen with the
  lime wordmark glowing off the panel: `kit/old-opengraph.jpg`. It is stale. The
  instinct is right, so beat it.
- **Lime is `#d4fd80`** (`oklch(0.9392 0.1588 124.39)`), ink black is `#0a0a0a`.
  Those own the picture. Real light may bring other colours in as reflection,
  dispersion or bounce. "Wow good" to him is literal colour, refraction and
  light; tasteful restraint in an effect is a fail.
- **Words**: the wordmark `jass` in Excalifont must be readable in the picture
  at 300px wide and inside the centre 630x630 square. Any other text in shot
  must be the site's real copy (`src/intro.ts`, `src/data/projects/*.md`) in the
  site's real faces. Invent no words. Every platform prints the title and
  description beside the card, so nothing else needs to be legible.
- **Crops**: Discord shows it whole at about 550px; X rounds the corners and
  lays a title pill over the bottom-left; WhatsApp and small iMessage bubbles
  take the centre square. Keep the subject clear of all of them.
- Nothing rounded that reads as UI, no fake window chrome, no logos.

## Making it

Build one self-contained page, `<name>/card.html`, in
`.scratch/overnight/cards/`. No dependencies, no network. WebGL2 is the likely
tool: progressive path tracing or heavy supersampling is fine, because this
renders once and may take a minute. Text goes in as a texture drawn on a 2D
canvas from these files: `src/fonts/Excalifont-Regular.woff2`,
`resume/fonts/Baskervville-Regular.ttf`, `src/fonts/IoskeleyMono-Regular.woff2`,
`src/fonts/BaskervvilleAmpersand.woff2` (the ampersand only). Load them with
`FontFace` and wait for them. Build height fields from a real distance field so
the ink has a body.

It must be reproducible: fixed seeds, no clock, same picture every time. Set
`document.title = "ready"` when the exposure is finished.

Render the canvas at 2400x1260, then POST its PNG blob to `/shot/<name>.png` on
the kit server, which is already running at http://127.0.0.1:4493 and serves the
repo root. Do not start another one. Your page is
`http://127.0.0.1:4493/.scratch/overnight/cards/<name>/card.html`.

`node .scratch/overnight/cards/kit/develop.mjs .scratch/overnight/cards/shots/<name>.png .scratch/overnight/cards/<name>/card.jpg`
makes the 1200x630 JPEG and a contact sheet of the real crops. Keep the JPEG
under 280 KB (WhatsApp drops bigger ones); add a third argument for quality.

Look with your own eyes: `Read` the JPEG and the sheet, every iteration. Use
T3's browser (`preview_*`) to run the page, with `open=false,
reuseExistingTab=false`, your own `tabId` each call, and close it at the end.
Keep single GPU draws short (tile or accumulate) so the shared GPU never hangs.

Iterate at least eight times. Judge like a picky stranger who has seen a
thousand renders: does it look like a photograph, or like a shader? Common
tells: uniform sharpness, perfectly even light, plastic speculars, no contact
shadow, noise that is the same in shadow and highlight, everything centred.

Leave behind only `card.html`, `card.jpg` and a five-line `NOTES.md`: what it
is, how to re-render, what is still weak. Commit nothing; the lead commits.
