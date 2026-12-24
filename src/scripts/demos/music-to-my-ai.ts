/**
 * THE PAGE WRITES ITSELF, AND AN ORCHESTRA PLAYS IT.
 *
 * music-to-my-ai plays a chatbot's answer as it streams in. There have been two
 * acts for it here. In the first the page emptied and came back a chunk at a
 * time, one note for each. In the second the lights went out and the project's
 * orchestra flew about in the dark. jass, having seen both: "it's kind of
 * supposed to be a combination of both, right." So this is both. The page stays
 * the page, in its own theme and with every word in its own place, and the
 * instruments come and fly about on it with nobody holding them.
 *
 * ONE CHUNK, ONE NOTE, seen and heard. When some words land, one instrument
 * plays the next note of the tune at that moment, next to the line they're on,
 * and goes for them as it does. More words are a heavier note. Everybody else
 * plays under that, only ever on a chunk, and keeps to the sides.
 *
 * IT GROWS. One harp for the first few, somebody new every other row, brass for
 * a heading, and all of them for the last three chunks, which are the
 * project's own ending.
 *
 * IT IS THE PROJECT AND NOT A LOOKALIKE. The conductor, the players, the hall,
 * the instruments and their recordings are ported from it (./mtma/band,
 * ./mtma/room). The conductor is told what this page is made of, and what's
 * coming, which in the project nobody knows. The page is known before it
 * starts, so the whole piece is written first, and the players and the
 * instruments are handed the same list of notes.
 *
 * BY DAY AND BY NIGHT. On a white page they stand in daylight and their shadows
 * fall on the paper. On a dark one they're lit by the words, as in the project.
 *
 * TWO DOORS. A dwell is seven and a half seconds, the page gone and back, and
 * leaving the row ends it: an earlier one ran for fifteen, and that was the
 * sin. A press takes a chatbot's own pace, about fifteen, and leaving doesn't
 * end it: a click, Escape or a hidden tab does.
 *
 * NOTHING WAITS ON SOUND for long. The browser refuses to speak before the
 * reader's first gesture, and the picture has the clock, so a dwell on a fresh
 * page plays to an empty hall, and sound that turns up late comes in at the
 * right bar. It whispers, because a dwell is not consent.
 *
 * THE REAL PAGE IS NEVER TOUCHED. The act reads it and writes a copy of it on a
 * sheet over the top, so taking the sheet away is the page coming back whole.
 * The words are the site's own, so nothing is ever put in jass's mouth. Without
 * WebGL the page still writes itself, with its notes. Reduced motion: nothing
 * at all.
 *
 * This file is only the doors (./doors.ts). The act's own code and the
 * instruments (three.js and all) come when a mouse stops on the row. The
 * recordings, 1.4 MB, wait until somebody could hear them.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    'li[data-entry="music-to-my-ai"]',
  );
  const main = document.querySelector<HTMLElement>("main");
  if (!row || !main) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const open = doors(row, () => import("./mtma/act"));
  entry({
    el: row,
    sound: true,
    act: open((act, ask) => act.perform(main, ask)),
  });
}
