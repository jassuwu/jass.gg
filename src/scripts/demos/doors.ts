/**
 * TWO DOORS TO AN ACT THAT HAS TO BE FETCHED. A dwell and a press ask for the
 * same row differently, and the difference shows most while nothing is here
 * yet.
 *
 * A PRESS has asked for the page, so it holds the stage from the moment it
 * lands: every way out already works, and nothing else can start in between.
 *
 * A DWELL has asked for nothing, so it holds nothing. It takes the stage when
 * it is ready, if the pointer is still there and the stage is still free, and
 * until then a press on the same row is a press and not a way out of an act
 * nobody has seen.
 *
 * A PRESS WHILE THE DWELL PLAYS is the same thing asked for out loud: the
 * friend may have just said "til u click me". So on the row's own words it is
 * no way out. The dwell makes way and the press gets what a press gets.
 *
 * The code comes when a mouse has stopped on the row for a beat (`near()`). So
 * do the sounds, if the page is allowed to make any yet. If it isn't, they wait
 * until the dwell plays or a button goes down: it is 1.3 MB on two of the rows,
 * and a mouse that rests and moves on would never have heard it. A finger going
 * down may be a scroll, so it only fetches the code.
 */
import { claim, isOccupied, near, occupy } from "@/scripts/friend";
import { isAwake } from "@/scripts/sound";

export interface Ask {
  /** Where the press was, on the page. A dwell has no such place. */
  at?: { x: number; y: number };
  /** For the easy out of a dwell: a press that asks for more is not one. */
  louder?: (e: PointerEvent) => boolean;
  /** The act is ready. Its release, or nothing if nobody wants it any more. */
  stage(): (() => void) | undefined;
}

interface Act {
  /** Get ready, short of the sounds unless they are wanted too. */
  warm(sounds: boolean): void;
  end(): void;
}

/** Whoever pressed has stopped asking after this long. */
const LATE_MS = 4000;

export function doors<A extends Act>(
  row: HTMLElement,
  load: () => Promise<A>,
): (play: (act: A, ask: Ask) => unknown) => () => void {
  let act: A | undefined;
  const fetchAct = async (sounds?: boolean): Promise<A | undefined> => {
    try {
      act ??= await load();
      if (sounds !== undefined) act.warm(sounds);
    } catch {
      /* Offline, or a deploy under our feet. The next ask tries again. */
    }
    return act;
  };
  near(row, () => void fetchAct(isAwake()));

  /* Which door. The handle hears the click before friend.ts does, and forgets
     it straight after, in case friend.ts had a reason to refuse it. A key
     presses nowhere, so its place is the end of the line. */
  let at: Ask["at"];
  let dwelt = false;
  const handle = row.querySelector<HTMLElement>(":scope > a + span");
  const louder = (e: PointerEvent): boolean =>
    !e.button && !!handle?.contains(e.target as Node);
  handle?.addEventListener(
    "pointerdown",
    (e) => void fetchAct(e.pointerType === "touch" ? undefined : true),
  );
  handle?.addEventListener(
    "click",
    (e) => {
      if (dwelt) act?.end();
      const end = [...handle.getClientRects()].at(-1);
      at =
        e.detail || !end
          ? { x: e.pageX, y: e.pageY }
          : { x: end.right + scrollX, y: end.top + end.height / 2 + scrollY };
      setTimeout(() => (at = undefined));
    },
    true,
  );

  /* A dwell belongs to the row, and ends with it, here or still on its way.
     (friend.ts sends a leave of its own when Escape or Tab calls one off.) */
  let asked = 0;
  row.addEventListener("pointerdown", () => asked++);
  row.addEventListener("pointerleave", () => {
    asked++;
    if (dwelt) act?.end();
  });

  return (play) => () => {
    const place = at;
    dwelt = !place;
    const mine = ++asked;
    const wait = place && claim(LATE_MS);
    const stage = (): (() => void) | undefined => {
      if (wait) return wait.keep();
      const wanted = mine === asked && !document.hidden;
      return wanted && !isOccupied() ? occupy() : undefined;
    };
    void fetchAct(true)
      .then(
        (a) =>
          a &&
          play(a, { at: place, louder: place ? undefined : louder, stage }),
      )
      /* Whatever goes wrong in there, the page comes back. */
      .catch(() => act?.end())
      .finally(() => wait?.drop());
  };
}
