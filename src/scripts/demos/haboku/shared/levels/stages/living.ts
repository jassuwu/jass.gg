/*! Stage geometry derived from KanjiVG, (C) Ulrich Apel, CC BY-SA 3.0: https://kanjivg.tagaini.net */
import { Mat } from "../../types.ts";
import type { Motion } from "../types.ts";
import { dot, pen, stage } from "../pen.ts";

const { OneWay } = Mat;

/** 心. A slow heart. Each beat moves what you stand on. */
const beat = (dx: number, dy: number, phase: number): Motion => ({
  type: "slide",
  dx,
  dy,
  period: 76,
  phase,
});
export const kokoro = stage("kokoro", {
  backdrop: "blossoms",
  strokes: [
    {
      path: pen(
        [
          [
            [330, 520],
            [300, 610],
            [196, 716],
          ],
        ],
        { R: 38, start: "thin", min: 18 },
      ),
      mat: OneWay,
      motion: beat(-20, 22, 0),
    },
    {
      path: pen(
        [
          [
            [470, 460],
            [560, 660],
            [760, 830],
            [1060, 890],
            [1400, 880],
          ],
          [
            [1400, 880],
            [1424, 800],
            [1410, 690],
          ],
        ],
        { R: 34, end: "hook", min: 14 },
      ),
      hp: 90,
    },
    {
      path: dot(800, 380, 980, 470, 36),
      mat: OneWay,
      motion: beat(0, -34, 0.1),
    },
    {
      path: dot(1340, 440, 1540, 570, 36),
      mat: OneWay,
      motion: beat(26, -20, 0.2),
    },
  ],
  spawns: [
    [720, 640],
    [1330, 700],
    [890, 200],
    [1450, 300],
    [950, 700],
    [1150, 700],
  ],
  drops: [[640, 1480]],
});
