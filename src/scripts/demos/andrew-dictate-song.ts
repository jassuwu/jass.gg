/**
 * VOICE IN, TEXT OUT (ticket 21, and then the part you can see). The entry
 * is named andrew-dictate; the joke only lands if you've heard the edits. So
 * the row hums its own source material: 4.6 seconds of the sped-up "tourner
 * dans le vide" phrase, THE tate edit song. And because the thing it names is
 * a dictation app, the row does what the app does with a voice: the lamp
 * lights, the light moves with the sound, and what was sung comes out typed.
 *
 * ALL OF IT IS THE APP'S. The lamp is its overlay, wave and golds and glass
 * (./dictate/lamp.ts). The words are what its own model heard in this clip,
 * mistakes and all (./dictate/take.ts). The two clicks are its two chimes.
 * They are also what a deaf reader used to be denied here: every word of the
 * joke, as it is sung.
 *
 * NOBODY IS LISTENING. The song is a file and the lamp reads the file. This
 * row performs; it never asks for a microphone.
 *
 * TWO DOORS. A dwell happens inside the row: the description's line is the
 * lamp, at the app's own size, and turns into text from left to right. A
 * click lights the lamp at the foot of the window, where the app keeps it, as
 * wide as the window, and puts a caret in the page that follows your hand,
 * because the readme says "the text lands where your cursor is". Then it does.
 *
 * Whisper tier at both doors: jass tuned this level to his own ear, and one
 * act gets one loudness (`LOUD` in ./dictate/act.ts). Leaving the row ends
 * the dwell, and a click on its words turns it into the other. Otherwise a
 * click, Escape or a hidden tab ends either, and so does a
 * scroll or leaving the window once it has the page.
 *
 * NOTHING WAITS ON SOUND: before the reader's first gesture, or muted, the
 * lamp runs off the recording and the wall clock and the act is all there,
 * silently. Reduced motion gets the song and its words, set in place.
 *
 * This file is only the doors (./doors.ts). The act is fetched when a pointer
 * first enters the section, and its sounds when one reaches the row.
 */
import { entry } from "@/scripts/friend";
import { doors } from "./doors";

export function register(): void {
  const row = document.querySelector<HTMLElement>(
    'li[data-entry="andrew-dictate"]',
  );
  const main = document.querySelector<HTMLElement>("main");
  if (!row || !main) return;

  const open = doors(row, () => import("./dictate/act"));
  entry({
    el: row,
    sound: true,
    act: open((act, ask) => act.perform(row, main, ask)),
    still: open((act, ask) => act.still(row, ask)),
  });
}
