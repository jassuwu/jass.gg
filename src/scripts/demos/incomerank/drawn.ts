/**
 * THE DRAWN SHAFT: the ride as it was before it had a building, kept because
 * it is the product's own renderer. `towerBody` is the function that draws
 * the live reveal, the share pages and the OG cards at incomerank.jass.gg.
 *
 * Two jobs now. Where there is no WebGL2 it is the ride, whole. And for a
 * reader who asked for less motion it is the still: the product ships exactly
 * this frame as its share card, the landed shaft with YOU lit, the guess left
 * below and the gap in people, so that frame appears, holds a beat, and goes.
 *
 * The box is a small portrait window centred on the row, on an opaque ground
 * in the page's colour, with the product's own top-and-bottom fade and a side
 * fade to match, so the crowd thins into the page and nothing has an edge.
 * The car is laid over it at the product's own eye-line fraction, exactly as
 * its remotion Shaft draws it, so the floor lines land on it to the pixel.
 */
import {
  buildTower,
  camYFor,
  CAR_FRAC,
  SHAFT_HALF,
  towerBody,
  VIEW_H,
  WORLD_CDF,
  worldY,
  type TowerColors,
} from "../incomerank-tower";
import { scenery } from "@/scripts/friend";
import { open, ratchet, type Hold, type Session } from "./exits";
import {
  BOTTOM,
  GAP_LABEL,
  GUESS_DAILY,
  GUESS_LABEL,
  PEAK,
  PEAK_LABEL,
  YOU_DAILY,
  YOU_LABEL,
} from "./numbers";

/* ---- the beats (ms), the product's order at a row's length ---- */

const ENTRY_END = 600;
const ASCENT = 2000;
const ASCENT_END = ENTRY_END + ASCENT;
const HOLD_END = ASCENT_END + 1500;
const TAIL = 3200;
const TAIL_END = HOLD_END + TAIL;
const TOTAL = TAIL_END + 1300;
/* The still holds about as long as the product's HOLD beat, and a little. */
const STILL_MS = 3000;

/* ---- the box ---- */

/* Portrait, the shaft's own shape. The height sets the scale, 300 viewBox
   units into 220px, and the width buys a margin of page either side of the
   walls so the side fade has something to fade. */
const H_PX = 220;
const W_PX = 220;
/* The product's labels at this scale land under 7px, so they are lifted until
   they sit near the page's micro step. 1.6 is as far as it goes before
   neighbouring famous floors start overprinting each other. */
const FONT_SCALE = 1.6;
const TAG_SCALE = 1.25;
const DOTS = 1400;

const VB_W = W_PX / (H_PX / VIEW_H);
/* Where the walls fall inside the box, for the car's eye-line. */
const WALL_PCT = ((VB_W / 2 - SHAFT_HALF) / VB_W) * 100;

/* Tokens only: the tower speaks in CSS colour strings, so it speaks in the
   page's own. `you` is the text-safe accent rather than the mark, because the
   product's YOU pill sets its text in paper, and in light mode paper is
   white, which the invariant lime could not carry. */
const COLORS: TowerColors = {
  wall: "var(--color-muted-foreground)",
  crowd: "var(--color-foreground)",
  you: "var(--color-accent)",
  rich: "var(--color-muted-foreground)",
  ink: "var(--color-foreground)",
  muted: "var(--color-muted-foreground)",
  guess: "var(--color-muted-foreground)",
  paper: "var(--color-background)",
};

const easeInOutCubic = (x: number): number =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const logLerp = (a: number, b: number, t: number): number =>
  Math.pow(10, Math.log10(a) + (Math.log10(b) - Math.log10(a)) * t);

/** The income at the car line at time t: the product's camera, in ms. */
function camDailyAt(t: number): number {
  if (t <= ENTRY_END) return BOTTOM;
  if (t < ASCENT_END)
    return logLerp(BOTTOM, YOU_DAILY, easeInOutCubic((t - ENTRY_END) / ASCENT));
  if (t <= HOLD_END) return YOU_DAILY;
  if (t < TAIL_END) return logLerp(YOU_DAILY, PEAK, (t - HOLD_END) / TAIL);
  return PEAK;
}

interface Shaft {
  body: string;
  landing: string;
  peak: string;
}

/* Built once and kept: only the viewBox and the crowd's blur move. */
let shaft: Shaft | undefined;

function build(): Shaft {
  if (shaft) return shaft;
  const t = buildTower(WORLD_CDF, YOU_DAILY, DOTS);
  const k = FONT_SCALE;
  const nn = (v: number): number => Math.round(v * 100) / 100;
  /* The body, YOU hidden: the car overlay is the marker until it lands. The
     guess is baked in with the product's own pill so the ride passes it. */
  const body = towerBody(t, COLORS, {
    live: true,
    hideYou: true,
    guessDaily: GUESS_DAILY,
    guessTopLabel: GUESS_LABEL,
    quietFloors: true,
    fontScale: k,
    tagScale: TAG_SCALE,
  });
  /* The landing: the same renderer clamped to a two-unit band around YOU,
     which leaves it nothing to draw but that floor. Below it, centred in the
     gap, the people between the bet and the fact. */
  const yy = t.you.y;
  const gy = worldY(GUESS_DAILY);
  const halo = `paint-order="stroke" stroke="${COLORS.paper}" stroke-width="${nn(2 * k)}" stroke-linejoin="round"`;
  const landing =
    towerBody(t, COLORS, {
      live: false,
      clampTopY: yy - 1,
      clampBottomY: yy + 1,
      youLabel: YOU_LABEL,
      fontScale: k,
      tagScale: TAG_SCALE,
    }) +
    `<text x="0" y="${nn((yy + gy) / 2 + 2.6 * k)}" text-anchor="middle" font-size="${nn(7.4 * k)}" fill="${COLORS.muted}" letter-spacing="0.3" ${halo}>${GAP_LABEL.toUpperCase()}</text>`;
  /* The ceiling's number, right-anchored on Elon's floor, in his colour. */
  const peak = `<text x="${nn(SHAFT_HALF - 6 * k)}" y="${nn(worldY(PEAK) + 8 * k)}" text-anchor="end" font-size="${nn(7.4 * k)}" font-weight="700" fill="${COLORS.you}" letter-spacing="0.2" ${halo}>${PEAK_LABEL}</text>`;
  shaft = { body, landing, peak };
  return shaft;
}

/** Mount the shaft over the row, as the ride or as the still. */
export function drawn(
  row: HTMLElement,
  rides: boolean,
  at: { x: number; y: number } | undefined,
  hold: Hold,
  mine?: (e: PointerEvent) => boolean,
): Session {
  const { body, landing, peak } = build();

  const box = document.createElement("div");
  /* Real text in the machine role: the labels are facts, and the mono is the
     only face on the page that could pass for an instrument's. */
  box.className = "font-machine";
  box.style.cssText =
    `position:absolute;z-index:10;width:${W_PX}px;height:${H_PX}px;` +
    `background:var(--color-background);pointer-events:none;overflow:hidden;` +
    `mask-image:linear-gradient(to bottom,transparent,#000 9%,#000 91%,transparent),` +
    `linear-gradient(to right,transparent,#000 8%,#000 92%,transparent);` +
    `mask-composite:intersect;`;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block";
  svg.innerHTML =
    body +
    `<g class="ir-land" opacity="${rides ? 0 : 1}">${landing}</g>` +
    `<g class="ir-peak" opacity="0">${peak}</g>`;
  box.append(svg);

  /* The car: the product's eye-line at CAR_FRAC, wall to wall, and the
     glowing dot the floors land on. */
  const car = document.createElement("div");
  car.style.cssText = `position:absolute;left:${WALL_PCT}%;right:${WALL_PCT}%;top:${CAR_FRAC * 100}%;height:0`;
  car.innerHTML =
    `<div style="position:absolute;left:0;right:0;top:-1px;height:2px;background:var(--color-accent);opacity:.9"></div>` +
    `<div style="position:absolute;left:50%;top:0;width:10px;height:10px;transform:translate(-50%,-50%);border-radius:9999px;background:var(--color-accent);box-shadow:0 0 0 4px color-mix(in oklab,var(--color-accent) 22%,transparent)"></div>`;
  box.append(car);

  const blur = svg.querySelector("feGaussianBlur");
  const look = (daily: number): void =>
    svg.setAttribute(
      "viewBox",
      `${-VB_W / 2} ${camYFor(daily)} ${VB_W} ${VIEW_H}`,
    );
  look(rides ? BOTTOM : YOU_DAILY);

  const place = (): void => {
    const r = row.getBoundingClientRect();
    /* Centred on the row, then clamped so the whole shaft is on screen. */
    const top = Math.max(
      8,
      Math.min(r.top + r.height / 2 - H_PX / 2, innerHeight - H_PX - 8),
    );
    box.style.left = `${scrollX + r.left + (r.width - W_PX) / 2}px`;
    box.style.top = `${scrollY + top}px`;
  };
  place();
  document.body.append(scenery(box));
  addEventListener("resize", place);

  let frame = 0;
  let timer = 0;
  const tidy = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    removeEventListener("resize", place);
  };
  const session = open(hold, row, box, false, at, tidy, mine);

  if (!rides) {
    /* No fades: the reader asked for none. */
    timer = window.setTimeout(() => session.end(false), STILL_MS);
    return session;
  }

  box.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 140,
    easing: "ease-out",
  });
  const reveal = (what: string): void => {
    svg.querySelector(what)?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 260,
      easing: "ease-out",
      fill: "forwards",
    });
  };

  const sound = ratchet(false, Math.log10(BOTTOM));
  const t0 = performance.now();
  let prevY = worldY(BOTTOM);
  let prevT = t0;
  let landed = 0;
  const step = (now: number): void => {
    if (!session.live) return;
    const t = now - t0;
    const daily = camDailyAt(t);
    look(daily);
    sound.to(Math.log10(daily));

    /* Velocity blur on the crowd, the product's curve. */
    const y = worldY(daily);
    const speed = Math.abs(y - prevY) / Math.max(1, now - prevT);
    blur?.setAttribute(
      "stdDeviation",
      `0 ${Math.min(4, speed * 8).toFixed(2)}`,
    );
    prevY = y;
    prevT = now;

    if (landed < 1 && t >= ASCENT_END) {
      landed = 1;
      sound.land();
      reveal(".ir-land");
    }
    if (landed < 2 && t >= TAIL_END) {
      landed = 2;
      sound.land();
      reveal(".ir-peak");
    }
    if (t >= TOTAL) {
      const fade = box.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 200,
        easing: "ease-out",
        fill: "forwards",
      });
      fade.onfinish = () => session.end(false);
      return;
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return session;
}
