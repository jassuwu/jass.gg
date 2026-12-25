/**
 * How it's dressed: incomerank's own styles (src/components/Evening.astro and
 * src/styles/global.css), in a shadow root so that neither page's reach the
 * other's. Only what the preview shows is here: no buttons, no hint.
 */
export const DISPLAY = "incomerank display";
export const TEXT = "incomerank text";

/** The top of a sheet of paper that was torn, not cut. */
const TORN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 50' preserveAspectRatio='none'%3E%3Cpath d='M0 7l19-2 22 3 17-4 26 2 21-3 18 4 29-2 16 3 27-4 22 2 19-3 24 4 28-3 17 2 23-3 26 4 20-2 25 3 18-4 27 2 22-2 24 4 19-3 28 2 21-3 17 3 25-2V50H0z'/%3E%3C/svg%3E") 0 0 / 600px 100% repeat-x`;

export const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :host { position: fixed; inset: 0; z-index: 60; }
  .evening { --paper: #f4f0e7; --accent: #df2f1b; --edge: 1.7rem; position: absolute; inset: 0; overflow: hidden; color: #fff4e3; font: 500 16px/1.5 "${TEXT}", Inter, system-ui, sans-serif; -webkit-font-smoothing: antialiased; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
  .evening.lit { background: #1b1838; }
  .sky { position: absolute; inset: 0; width: 100%; height: 100%; display: block; opacity: 0; transition: opacity 1.1s ease; }
  .sky.on { opacity: 1; }

  .dusk { position: absolute; inset: 0; transition: opacity 1.1s ease; }
  .dusk.gone { opacity: 0; }
  .dusk i, .dusk .print { position: absolute; inset: 0; opacity: 0; }
  .dusk .print { width: 100%; height: 100%; transition: opacity 0.9s ease; }
  .dusk .gold { background: linear-gradient(#cdb795 0%, #c9925f 38%, #b9603b 63%, #8a452c 64%, #4c2f20 100%); transition: opacity 0.9s ease; }
  .dusk .blue { background: linear-gradient(#14132f 0%, #2f2350 28%, #6a3450 47%, #a5532f 61%, #c07a3a 64%, #232a15 64.6%, #10150b 100%); transition: opacity 1.5s ease 0.5s; }
  .dusk .ground { top: 64.4%; background: linear-gradient(#2b3218, #10150b); transition: opacity 0.8s ease; }
  .dusk.on i, .dusk.on .print { opacity: 1; }
  .dusk canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .dusk b { position: absolute; left: 0; top: 0; opacity: 0; transform-origin: center; border-radius: 9999px; background: var(--accent); box-shadow: 0 0 12vmin 2vmin #ff7a4a66; will-change: transform; }

  .bar { position: absolute; z-index: 1; inset: 0 0 auto; padding: max(1.1rem, env(safe-area-inset-top)) max(1.4rem, env(safe-area-inset-left)) 0; opacity: 0; transition: opacity 0.6s ease; }
  .lit .bar { opacity: 1; }
  .brand { font-size: 0.78rem; font-weight: 600; opacity: 0.8; text-shadow: 0 1px 10px #1b183899; }

  .say { position: absolute; left: max(1.4rem, env(safe-area-inset-left)); top: calc(max(1.1rem, env(safe-area-inset-top)) + 2.7rem); max-width: min(38rem, calc(100vw - 5.5rem)); opacity: 0; transition: opacity 0.35s ease; isolation: isolate; }
  .say.on { opacity: 1; }
  .say::before { content: ""; position: absolute; z-index: -1; inset: -9rem -9rem -5rem -5rem; background: radial-gradient(farthest-side at 34% 42%, #17132fcc, #17132fb0 40%, #17132f66 66%, transparent); transition: opacity 0.9s ease; }
  .space .say::before { background: radial-gradient(farthest-side at 34% 42%, #000c, #000a 45%, #0005 70%, transparent) !important; }
  .say h2 { font-family: "${DISPLAY}", ui-sans-serif, system-ui, sans-serif; font-weight: 700; letter-spacing: -0.02em; font-size: clamp(1.9rem, 6.4vw, 3.7rem); line-height: 1; font-variant-numeric: tabular-nums; text-wrap: balance; text-shadow: 0 2px 24px #17132fcc; }
  .say p { margin-top: 0.7rem; font-size: clamp(1.12rem, 2.2vw, 1.5rem); font-weight: 500; line-height: 1.35; max-width: 34rem; text-wrap: balance; text-shadow: 0 1px 12px #17132fcc; }
  .say.huge { max-width: none; }
  .say.huge p { max-width: min(42rem, calc(100vw - 2.8rem)); }
  .say.huge h2 { font-size: min(calc(172vw / var(--n, 8)), 11rem); letter-spacing: -0.045em; line-height: 0.86; white-space: nowrap; }
  .say.hard { transition: none; }

  .tag { position: absolute; left: 0; top: 0; padding: 0.28rem 0.66rem 0.32rem; border-radius: 9999px; background: #17132fb3; font-size: 0.84rem; font-weight: 500; line-height: 1.25; white-space: nowrap; opacity: 0; transition: opacity 0.25s ease; font-variant-numeric: tabular-nums; }
  .tag.on { opacity: 1; }
  .tag.red { background: var(--accent); color: var(--paper); }
  .tag.lantern { transition: opacity 0.12s ease; }
  .evening:not(.cold) .tag.lantern { font-size: clamp(1.25rem, 2.4vw, 1.7rem); font-weight: 600; padding: 0.3rem 0.95rem 0.38rem; }

  .scale { position: absolute; right: max(1.1rem, env(safe-area-inset-right)); top: 21%; bottom: calc(var(--edge) + 6.6rem); width: 15rem; opacity: 0; transition: opacity 0.7s ease; text-align: right; font-variant-numeric: tabular-nums; isolation: isolate; }
  .scale.on { opacity: 1; }
  .scale::before { content: ""; position: absolute; z-index: -1; inset: -4rem -1.1rem -4rem 1rem; background: linear-gradient(90deg, transparent, #07090cb3 45%, #07090ce0); mask-image: linear-gradient(transparent, #000 4rem, #000 calc(100% - 3rem), transparent); }
  .bar-line { position: absolute; right: 0; bottom: 0; width: 2px; background: #dfe8f2b3; }
  .bar-line.mine { width: 4px; right: -1px; background: var(--accent); }
  .scale .gap { position: absolute; right: -5px; bottom: 4px; width: 12px; height: 74px; background: repeating-linear-gradient(#dfe8f2b3 0 3px, transparent 3px 11px) center / 2px 100% no-repeat; }
  .scale span { position: absolute; right: 1.15rem; bottom: 0; margin-bottom: -0.7em; white-space: nowrap; line-height: 1.15; text-shadow: 0 1px 8px #07090c; transition: opacity 0.25s ease; }
  .scale .m { font-size: 1.12rem; font-weight: 600; }
  .scale .m::after { content: ""; position: absolute; right: -1.15rem; margin-right: -5px; top: 0.05em; width: 12px; height: 12px; border-radius: 50%; background: #eef3f8; }
  .scale .m b { display: block; font-weight: inherit; }
  .scale .m small { position: absolute; right: 0; top: 1.32em; font-size: 0.98rem; font-weight: 500; opacity: 0.85; }
  .scale .you { color: #ff6a52; }
  .scale .you::after { width: 18px; height: 18px; margin-right: -8px; top: -0.1em; background: var(--accent); box-shadow: 0 0 1.1rem 0.2rem #ff3b2599; }
  .scale .you small { color: #eef3f8; }
  .scale .now::after { background: transparent; border: 2px solid #eef3f8; }
  .scale .n { font-size: 0.98rem; font-weight: 500; opacity: 0.85; }
  .scale .off { opacity: 0 !important; }
  /* incomerank's own dark, begun further out: on a phone "you and the poorest person" is as wide as it is, and there the streaks went through the words. */
  @media (max-width: 640px) { .scale::before { left: -4.5rem; } .scale { top: 30%; bottom: calc(var(--edge) + 13rem); width: 12rem; } .scale .m { font-size: 0.95rem; } .scale .m small, .scale .n { font-size: 0.86rem; } }

  .evening.cold { background: #06080b; color: #eef3f8; }
  .cold .say::before { background: radial-gradient(farthest-side at 34% 42%, #06080bd9, #06080bb0 45%, #06080b55 72%, transparent); }
  .cold .say h2, .cold .say p { text-shadow: 0 2px 20px #06080b; }

  /* This page is the paper. All you see of it from up there. */
  .edge { position: absolute; inset: auto 0 0; height: var(--edge); background: var(--color-background); mask: ${TORN}; transform: translateY(100%); transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .edge.on { transform: none; }

  /* Which number it is that's being placed: how incomerank's own form writes it. */
  .sum { font-family: "${DISPLAY}", ui-sans-serif, system-ui, sans-serif; font-weight: 700; letter-spacing: -0.02em; font-size: clamp(1.25rem, 3vw, 1.7rem); line-height: 1.1; margin-bottom: 0.9rem; width: fit-content; border-bottom: 2px solid var(--accent); padding-bottom: 0.3rem; font-variant-numeric: tabular-nums; }
  .sum small { font: 500 1rem "${TEXT}", system-ui, sans-serif; letter-spacing: 0; opacity: 0.85; margin-left: 0.45em; }

  @media (max-height: 480px) {
    .say { top: calc(max(0.7rem, env(safe-area-inset-top)) + 1.8rem); max-width: 48vw; }
    .say h2 { font-size: clamp(1.5rem, 7.5vh, 2.4rem); }
    .say.huge h2 { font-size: min(calc(90vw / var(--n, 8)), 26vh); }
    .say p { font-size: 1rem; }
    .sum { margin-bottom: 0.4rem; }
  }
`;
