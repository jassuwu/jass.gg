/* Every take, and the size of window it is shot in. Used from the stage:
   `set.run(TAKES.wide)`, or `set.run(TAKES.wide.filter(...))` for a few. */
const wide = { w: 1152, h: 648, dpr: 2 };
const tall = { w: 540, h: 675, dpr: 2 };
/* The plain page needs its toys above the fold, and the camera goes right in
   to one word of it, so it is shot at twice the size of the film. */
const page = { w: 1440, h: 810, dpr: 8 / 3 };
const pageTall = { w: 624, h: 780, dpr: 2.6 };
const names = [
  ...["slap", "board", "strings", "receipt", "situation", "quilt"],
  ...["lamp", "drop", "blade", "subway", "collapse"],
  ...["curtain", "company", "flood", "still"],
];
const more = {
  slap: { page: true },
  still: { page: true },
  /* the camera ends up close enough to read it */
  drop: { fine: 1.25 },
  /* a press, in this film, and not somebody's run in somebody's game */
  flood: { path: "/404", hash: "#flood=60", seed: 1 },
};
const list = (size, plain, tail) =>
  names.map((shot) => {
    const { page: isPage, fine = 1, ...rest } = more[shot] ?? {};
    const as = shot + tail;
    const { dpr } = size;
    return isPage
      ? { shot, as, ...plain, ...rest }
      : { shot, as, ...size, dpr: dpr * fine, ...rest };
  });
window.TAKES = {
  wide: list(wide, page, ""),
  tall: list(tall, pageTall, "-tall"),
  only: (which, ...some) =>
    window.TAKES[which].filter((t) => some.includes(t.shot)),
};
