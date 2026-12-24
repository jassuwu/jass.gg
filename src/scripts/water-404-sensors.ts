/**
 * ASKING FOR THE SENSORS. The tank is in the phone, and iOS only hands out
 * which way the phone is tilted from inside a tap. A tap there is a touch that
 * ENDS: a finger going down does not count, and Safari never tells the window
 * about a click on something that is not a link or a button.
 */
interface Askable {
  requestPermission?: () => Promise<string>;
}

const gates = (): Askable[] => {
  const all: unknown[] = [];
  if (typeof DeviceMotionEvent !== "undefined") all.push(DeviceMotionEvent);
  if (typeof DeviceOrientationEvent !== "undefined")
    all.push(DeviceOrientationEvent);
  return all as Askable[];
};

/** Calls `attach` as soon as the sensors may be listened to: at once where
 * nobody has to be asked, never on a desk, and on iOS after a tap that
 * `counts` and a yes. Returns the way to stop asking. */
export function onSensors(
  counts: (x: number, y: number) => boolean,
  attach: () => void,
): () => void {
  if (!matchMedia("(pointer: coarse)").matches) return () => {};
  if (!gates().some((k) => k.requestPermission)) {
    attach();
    return () => {};
  }
  let done = false;
  const stop = (): void => {
    done = true;
    removeEventListener("touchend", onTap);
  };
  const onTap = (e: TouchEvent): void => {
    const t = e.changedTouches[0];
    /* a tap on a link is about the link */
    if (!t || (e.target as Element | null)?.closest?.("a,button")) return;
    if (!counts(t.clientX, t.clientY)) return;
    void Promise.all(
      gates().map((k) => k.requestPermission?.().catch(() => "")),
    ).then((said) => {
      /* neither yes nor no: it was a drag, so the next tap may ask again */
      if (done || !said.some((s) => s === "granted" || s === "denied")) return;
      stop();
      if (said.includes("granted")) attach();
    });
  };
  addEventListener("touchend", onTap, { passive: true });
  return stop;
}
