/**
 * THE CONSOLE IS A CONTROL PANEL. One object and not one word: the page, as
 * devtools would draw it. Every row is a getter, and devtools shows a getter it
 * hasn't read as `(...)`, which is a button. Open `toys`, press the dots beside
 * `mojify`, and the page behind the panel turns to text; what comes back in
 * the console is the row's own description. Typing `jass.toys.mojify` does the
 * same, with completion. `print` is there because that is how you find out
 * about the paper plane.
 *
 * It is one line, once, and it is not a warning, a table or a drawing, so a
 * console being used for something else stays usable. The act plays through
 * the row's handle, the same door as a tap, so it has the same ways out.
 */
export function open(): void {
  const page = bare("jass");
  for (const section of document.querySelectorAll("main section")) {
    const rows = bare(section.id);
    for (const row of section.querySelectorAll<HTMLElement>("li[data-entry]")) {
      const handle = row.querySelector<HTMLElement>(":scope > a + span");
      button(rows, row.dataset.entry ?? "", () => {
        row.scrollIntoView({ block: "nearest" });
        /* The page only says it has scrolled at the next frame, and a scroll is
           a way out of an act. */
        if (row.hasAttribute("data-acts"))
          requestAnimationFrame(() => handle?.click());
        return handle?.textContent?.trim();
      });
    }
    page[section.id] = rows;
  }
  for (const a of document.querySelectorAll<HTMLAnchorElement>("header li a"))
    page[a.textContent?.trim() ?? ""] = a.href;
  /* After the console has had its answer: the dialog stops everything. */
  button(page, "print", () => void setTimeout(print));

  Object.defineProperty(window, "jass", { value: page, configurable: true });
  console.log(page);
}

/** An object with nothing on it but what it is given, and a name to show. */
function bare(name: string): Record<string, unknown> {
  const Named = { [name]: class {} }[name];
  Object.setPrototypeOf(Named.prototype, null);
  return new Named() as Record<string, unknown>;
}

function button(on: object, name: string, get: () => unknown): void {
  Object.defineProperty(on, name, { get, enumerable: true });
}
