/**
 * THE CORNERS: what somebody finds who does things to a page that nobody does
 * to a page. None of it shows until it is asked for, and none of it says so.
 *
 *   print it         a paper plane (src/styles/print/sheet.css). All this file
 *                    does for it is get the drawing decoded ahead of time.
 *   drag a link      what comes up in your hand is that plane, and letting go
 *                    throws it. Fetched when a mouse first crosses a link.
 *                    A drag has no keyboard and no tap; the link is still the
 *                    link, so nobody is missing anything they need.
 *   open devtools    the page is in the console as an object you can play.
 *                    Fetched at the first sign that they are open.
 *   copy something   the plain text is untouched. The rich text, which used to
 *                    carry this page's colours along and paste as pale grey on
 *                    white from a dark screen, is just the words and links.
 *
 * View source is the fifth, and it is made at build time by
 * `scripts/typeset-head.mjs`.
 */
export function register(): void {
  /* See the last paragraph at the top of sheet.css. */
  const sheet = document.querySelector<HTMLLinkElement>("link[media=print]");
  if (sheet) sheet.media = "all";

  document.addEventListener("copy", copy);

  const near = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" || !(e.target as Element).closest("main a"))
      return;
    removeEventListener("pointerover", near);
    import("./paper-plane").then((m) => m.ready()).catch(() => {});
  };
  addEventListener("pointerover", near, { passive: true });

  devtools();
}

/**
 * Three signs that somebody has opened devtools, none of which touches the
 * console to find out: the shortcut, the page getting smaller inside a window
 * that didn't, and having been that way since it loaded. A browser with a
 * sidebar gives the same sign and gets an object in a console it never opens.
 * Opened from a menu into its own window it gives no sign at all, and then
 * there is nothing there, which is also fine.
 */
function devtools(): void {
  const open = (): void => {
    removeEventListener("resize", look);
    removeEventListener("keydown", key, true);
    import("./corners-console").then((m) => m.open()).catch(() => {});
  };
  const look = (): void => {
    if (outerHeight - innerHeight > 260 || outerWidth - innerWidth > 200)
      open();
  };
  const key = (e: KeyboardEvent): void => {
    if (
      e.code === "F12" ||
      (/^Key[CIJK]$/.test(e.code) &&
        ((e.metaKey && e.altKey) || (e.ctrlKey && e.shiftKey)))
    )
      open();
  };
  addEventListener("resize", look, { passive: true });
  addEventListener("keydown", key, true);
  look();
}

function copy(e: ClipboardEvent): void {
  const picked = getSelection();
  if (e.defaultPrevented || !picked || picked.isCollapsed) return;
  const box = document.createElement("div");
  for (let i = 0; i < picked.rangeCount; i++)
    box.append(picked.getRangeAt(i).cloneContents());
  for (const el of box.querySelectorAll("*")) {
    if (el.matches("svg, canvas, script, style, data, [aria-hidden=true]")) {
      el.remove();
      continue;
    }
    const href = el instanceof HTMLAnchorElement && el.href;
    for (const { name } of [...el.attributes]) el.removeAttribute(name);
    if (href) el.setAttribute("href", href);
  }
  e.clipboardData?.setData("text/plain", picked.toString());
  e.clipboardData?.setData("text/html", box.innerHTML);
  e.preventDefault();
}
