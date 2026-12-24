/**
 * The film is decoded here so the page never waits for it. All of the rules
 * are the Projector's; this only runs it flat out until it has nothing to do.
 */
import { Projector, type Ask } from "./film-codec";

const projector = new Projector((m, hand) =>
  self.postMessage(m, { transfer: hand }),
);

self.addEventListener("message", (e: MessageEvent<Ask>) => {
  projector.hear(e.data);
  while (projector.step());
});
