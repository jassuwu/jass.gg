/**
 * THE AGENTS GAG (ticket 16), the thin half. "im excited & scared by my
 * agents, mostly the former" is the only sentence on the site about how jass
 * thinks, and this is that sentence demonstrated rather than illustrated: ask
 * for it at the word "agents" and four cursors come out of it and start doing
 * things by themselves. What they do is in `agents-swarm.ts`; this file finds
 * the word and wires the doors, because the act is bigger than the rest of the
 * call sheet's modules and nobody who never touches the word should pay for it.
 *
 * "agents" is unmarked in the HTML on purpose. The page with JS off must be
 * whole, and a span whose only job is a gag would be the gag leaking into the
 * document. The word is found and wrapped here, at runtime, because the wrap
 * exists only so the friend has something to dwell on. It stays unmarked after
 * the wrap too: no cursor, no colour, nothing that says there is a gag here.
 *
 * TWO DOORS. A dwell plays it once per visit, because a friend doesn't repeat
 * the bit that landed. A click or a tap always plays it, because asking again
 * is asking, and a tap is the only way in on a phone at all.
 *
 * Reduced motion: nothing. A phantom cursor has no honest static form — a
 * frozen ghost is just a smudge — so no `still` is registered and the page
 * stays the page. The heavy half isn't fetched either.
 */
import { ambient, claim, free, near } from "@/scripts/friend";

const WORD = "agents";
/* Every phrase the swarm picks up, by literal match. If jass edits any one of
   them away the gag quietly doesn't register, and the page has lost nothing it
   had. */
const PROPS = [
  "toys",
  "useful things",
  "excited",
  "scared",
  "mostly the former",
];
const KEY = "agents-gag";
/* Asked for on a bad connection, the act can arrive after the reader has moved
   on. Past this it stays home: late is worse than never. */
const LATE_MS = 1500;

export function register(): void {
  const header = document.querySelector("main header");
  if (!header) return;

  /* Find the word by walking text nodes rather than by index into INTRO: the
     copy is jass's and this module must survive him editing it. The props are
     required in the same node, so the wrap can only ever land on the "agents"
     that sits in the paragraph it demonstrates. */
  const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
  let hit: Text | undefined;
  while (walker.nextNode()) {
    const t = walker.currentNode as Text;
    if (t.data.includes(WORD) && PROPS.every((w) => t.data.includes(w))) {
      hit = t;
      break;
    }
  }
  if (!hit) return;

  /* Split the word out and wrap it. A bare span: no class, no style, no
     rendered difference. */
  const text = hit.splitText(hit.data.indexOf(WORD));
  text.splitText(WORD.length);
  const word = document.createElement("span");
  text.before(word);
  word.append(text);

  /* A hand arriving is the first sign of intent, and the dwell it has to wait
     out is longer than the fetch. */
  const load = () => import("./agents-swarm");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const intent = (): void => {
    if (!still.matches) load().catch(() => {});
  };
  near(word, intent);
  word.addEventListener("pointerdown", intent, { once: true });

  /* The stage is claimed when the act is asked for, not when it arrives, so
     nothing else can start in between and every way out already works. */
  const act = (): void => {
    const wait = claim(LATE_MS);
    load()
      .then((m) => {
        const release = wait.keep();
        if (release) m.swarm(word, release);
      })
      .catch(wait.drop);
  };

  /* The act hides the real paragraph while it runs, and a selection the reader
     is holding would go with it. So the bit steps back. */
  const holding = (): boolean => getSelection()?.isCollapsed === false;

  ambient({
    el: word,
    once: KEY,
    act: () => {
      if (!holding()) return act();
      /* It also returns the once key it was handed on the way in, since a gag
         that never played shouldn't count as played. The friend spends the key
         before the act runs, so this reaches back into its pocket; same-page
         replay stays parked either way, and the refund buys the next page of
         the visit. */
      try {
        sessionStorage.removeItem(`friend:${KEY}`);
      } catch {
        /* no memory, nothing to refund */
      }
    },
  });

  /* The click door. A word is not a row, so it asks the friend the question
     `entry()` asks for one: is the stage free, and is this press not the one
     that just ended something. */
  word.addEventListener("click", (e) => {
    if (still.matches || !free(e) || holding()) return;
    act();
  });
}
