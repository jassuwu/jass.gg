// Hand-drawn pixels. X outline, o body (takes the player's colour), . transparent.

export interface Bitmap {
  rows: string[];
  hot: [number, number];
}

const outline = (rows: string[]): string[] => {
  const w = rows[0].length;
  const at = (x: number, y: number) => rows[y]?.[x] === "o";
  const out: string[] = [];
  for (let y = -1; y <= rows.length; y++) {
    let s = "";
    for (let x = -1; x <= w; x++) {
      if (at(x, y)) s += "o";
      else
        s +=
          at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)
            ? "X"
            : ".";
    }
    out.push(s);
  }
  return out;
};

const ARROW = [
  "X...........",
  "XX..........",
  "XoX.........",
  "XooX........",
  "XoooX.......",
  "XooooX......",
  "XoooooX.....",
  "XooooooX....",
  "XoooooooX...",
  "XooooooooX..",
  "XoooooooooX.",
  "XooooooXXXXX",
  "XoooXooX....",
  "XooXXooX....",
  "XoX..XooX...",
  "XX...XooX...",
  "X.....XooX..",
  "......XooX..",
  ".......XX...",
];

const HAND = [
  "....XX.........",
  "...XooX........",
  "...XooX........",
  "...XooX........",
  "...XooXXX......",
  "...XooXooXXX...",
  "XX.XooXooXooXX.",
  "XooXooXooXooXoX",
  "XoooooooooooooX",
  ".XooooooooooooX",
  "..XoooooooooooX",
  "..XooooooooooX.",
  "...XoooooooooX.",
  "...XooooooooX..",
  "....XXXXXXXX...",
];

const BEAM = [
  "XXXXXXXXX",
  "XooXXXooX",
  "XXoooooXX",
  "..XXoXX..",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "...XoX...",
  "..XXoXX..",
  "XXoooooXX",
  "XooXXXooX",
  "XXXXXXXXX",
];

const WAIT = [
  "XXXXXXXXXXXXX",
  "XoooooooooooX",
  "XXXXXXXXXXXXX",
  ".XoooooooooX.",
  ".XoooooooooX.",
  ".XXoooooooXX.",
  "..XXoooooXX..",
  "...XXoooXX...",
  "....XXoXX....",
  "...XXoooXX...",
  "..XXoooooXX..",
  ".XXoooooooXX.",
  ".XoooooooooX.",
  ".XoooooooooX.",
  "XXXXXXXXXXXXX",
  "XoooooooooooX",
  "XXXXXXXXXXXXX",
];

const MOVE = outline([
  "......o......",
  ".....ooo.....",
  "....ooooo....",
  "......o......",
  "..o...o...o..",
  ".oo...o...oo.",
  "ooooooooooooo",
  ".oo...o...oo.",
  "..o...o...o..",
  "......o......",
  "....ooooo....",
  ".....ooo.....",
  "......o......",
]);

const PENCIL = [
  "..........XX...",
  ".........XooX..",
  "........XooooX.",
  ".......XoXoooX.",
  "......XoooXoX..",
  ".....XoooooX...",
  "....XoooooX....",
  "...XoooooX.....",
  "..XoooooX......",
  "..XXoooX.......",
  ".XoXXoX........",
  ".XooXX.........",
  "XXoX...........",
  "XXX............",
  "X..............",
];

export const SKINS = [
  "arrow",
  "hand",
  "beam",
  "wait",
  "move",
  "pencil",
] as const;
export type Skin = (typeof SKINS)[number];

export const CURSORS: Record<Skin, Bitmap> = {
  arrow: { rows: ARROW, hot: [0, 0] },
  hand: { rows: HAND, hot: [5, 0] },
  beam: { rows: BEAM, hot: [4, 8] },
  wait: { rows: WAIT, hot: [6, 8] },
  move: { rows: MOVE, hot: [7, 7] },
  pencil: { rows: PENCIL, hot: [0, 14] },
};
