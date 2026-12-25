/** gather.ts on a thread of its own, so that nothing on the page has to wait for it */
import { gather, type Errand } from "./gather";
const self_ = self as unknown as {
  onmessage: ((e: MessageEvent<Errand>) => void) | null;
  postMessage(m: unknown, give?: Transferable[]): void;
};
self_.onmessage = (e) => {
  self_.postMessage({ kind: "here" });
  void gather(e.data, (news, give) => self_.postMessage(news, give));
};
