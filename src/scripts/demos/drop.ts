/**
 * "I'D LIKE TO SEE WHAT YOU SHIP." So show me. Drag anything onto the page and
 * the page takes it in: its own letters come loose and set themselves into the
 * thing you brought. Nothing leaves the browser; `drop/intake.ts` says how.
 *
 * This file is the doors, and it is all that loads until somebody uses one:
 *
 *   a drag    anything with files in it, from the moment it is over the window
 *   a paste   a picture, or text, anywhere that is not a field
 *   the words "what you ship" opens the system's own picker, for a thumb and
 *             for a keyboard, neither of which can drag
 *
 * The words are found and wrapped here, like "agents" in agents-gag.ts, so the
 * markup never hears of it. They look exactly as they did.
 *
 * A dropped file replaces the page with itself unless somebody says no, and
 * this says no even where the act cannot run.
 */
import {
  control,
  easyOut,
  free,
  hint,
  isOccupied,
  near,
} from "@/scripts/friend";

import type { Given } from "./drop/intake";

export const WORDS = "what you ship";

type Act = typeof import("./drop/act");
let act: Act | undefined;
let coming: Promise<Act> | undefined;
const load = (): Promise<Act> =>
  (coming ??= import("./drop/act").then(
    (m) => {
      m.warm();
      return (act = m);
    },
    (e: unknown) => {
      coming = undefined;
      throw e;
    },
  ));
const hush = (): void => {};

/** Hand it over, unless they have thought better of it before we are here. */
function bring(given: Given[], x: number, y: number): void {
  const off = easyOut(() => {
    off();
    given = [];
  });
  void load().then((m) => {
    off();
    return m.take(given, x, y);
  }, off);
}

export function register(): void {
  const able = "WebGL2RenderingContext" in window;
  const held = (e: DragEvent): boolean =>
    !!e.dataTransfer?.types.includes("Files");
  /* Every element the drag crosses sends an enter and then the last one a
     leave, so the page has been left when what was entered last is what is
     left. (Safari never says where a drag went, so it cannot be asked.) */
  let inside = false;
  let on: EventTarget | null = null;

  addEventListener("dragenter", (e) => {
    if (!held(e)) return;
    e.preventDefault();
    on = e.target;
    if (inside || !able) return;
    inside = true;
    const type = e.dataTransfer!.items[0]?.type ?? "";
    void load().then((m) => inside && m.near(type, e.clientX, e.clientY), hush);
  });
  addEventListener("dragover", (e) => {
    if (!held(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "copy";
    act?.over(e.clientX, e.clientY);
  });
  addEventListener("dragleave", (e) => {
    if (e.target !== on || !inside) return;
    inside = false;
    act?.away();
  });
  addEventListener("drop", (e) => {
    if (!held(e)) return;
    e.preventDefault();
    inside = false;
    /* A drop can only be read while it is happening. */
    const given: Given[] = [...e.dataTransfer!.items].flatMap((i) => {
      const file = i.kind === "file" && i.getAsFile();
      return file ? { file, folder: i.webkitGetAsEntry?.()?.isDirectory } : [];
    });
    if (!able) return;
    /* Letting go of something is a gesture, but no pointer comes up at the end
       of it, so the bus is told by hand, and only where it would be allowed. */
    if (navigator.userActivation?.hasBeenActive)
      document.documentElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Shift", bubbles: true }),
      );
    bring(given, e.clientX, e.clientY);
  });
  if (!able) return;

  /* In the middle of the window, where nobody was pointing. */
  const show = (given: Given[]): void => {
    if (given.length) bring(given, innerWidth / 2, innerHeight / 2);
  };
  addEventListener("paste", (e) => {
    const at = e.target as HTMLElement;
    if (isOccupied() || at.closest?.("input,textarea,[contenteditable]"))
      return;
    const files = [...(e.clipboardData?.files ?? [])];
    const text = e.clipboardData?.getData("text/plain") ?? "";
    show(
      files.length
        ? files.map((file) => ({ file }))
        : text.trim()
          ? [{ file: null, text }]
          : [],
    );
  });

  /* The closer is a paragraph with these words in its first text node. */
  const walk = document.createTreeWalker(
    document.querySelector("main header") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  let hit: Text | null;
  while ((hit = walk.nextNode() as Text | null))
    if (hit.data.includes(WORDS)) break;
  if (!hit) return;
  const text = hit.splitText(hit.data.indexOf(WORDS));
  text.splitText(WORDS.length);
  const door = document.createElement("span");
  text.before(door);
  door.append(text);
  control(door);
  door.style.cursor = "pointer";
  door.setAttribute("aria-describedby", hint());
  near(door, () => void load().catch(hush));
  /* Held out here because Safari will throw away an input that nobody is
     holding, while its picker is still open. */
  let pick: HTMLInputElement;
  door.addEventListener("click", (e) => {
    if (!free(e) || getSelection()?.isCollapsed === false) return;
    pick = document.createElement("input");
    pick.type = "file";
    pick.multiple = true;
    pick.onchange = () =>
      show([...(pick.files ?? [])].map((file) => ({ file })));
    pick.click();
    void load().catch(hush);
  });
}
