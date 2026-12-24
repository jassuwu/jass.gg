/**
 * THE DAYS on the quilt at the back of the stage: jass's last year on github,
 * both accounts, as quilt itself drew it. The service prints a calendar as an
 * svg in which every square carries its count and its date, and this turns that
 * print into patches. It is the copy in the repo and not today's: from the
 * stalls nobody can read a square.
 */
/** Weeks on the pattern. */
const WEEKS = 53;

export interface Day {
  /** Week, from the first one on the card, and weekday, sunday first. */
  week: number;
  dow: number;
  /** 0..4, by the product's own quartiles. */
  level: number;
  count: number;
  date: string;
}

export interface Calendar {
  days: Day[];
  /** Month names and the week each one starts in, as printed. */
  months: { week: number; text: string }[];
  /** The five colours of the card, empty first. */
  ramp: string[];
  /** The card's footer, one part per line: names, total, streak, address. */
  names: string[];
  facts: string[];
}

function read(svg: string): Calendar {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const num = (el: Element, at: string): number => Number(el.getAttribute(at));
  const days: Day[] = [];
  const cells: { x: number; y: number; fill: string; tip: string }[] = [];
  const ramp: string[] = [];
  for (const r of doc.querySelectorAll("g > rect")) {
    const fill = r.getAttribute("fill") ?? "#000";
    const tip = r.querySelector("title")?.textContent;
    if (tip) cells.push({ x: num(r, "x"), y: num(r, "y"), fill, tip });
    /* The only untitled squares on the card are its legend, less to more. */ else
      ramp.push(fill);
  }
  const x0 = Math.min(...cells.map((c) => c.x));
  const y0 = Math.min(...cells.map((c) => c.y));
  /* cell + gap, read off the print */
  const step = Math.min(...cells.filter((c) => c.x > x0).map((c) => c.x)) - x0;
  for (const c of cells) {
    const m = /^(\d+) .* (\d{4}-\d\d-\d\d)$/.exec(c.tip);
    days.push({
      week: Math.round((c.x - x0) / step),
      dow: Math.round((c.y - y0) / step),
      level: Math.max(0, ramp.indexOf(c.fill)),
      count: m ? Number(m[1]) : 0,
      date: m?.[2] ?? "",
    });
  }
  const months: Calendar["months"] = [];
  let names: string[] = [];
  let facts: string[] = [];
  for (const t of doc.querySelectorAll("g > text")) {
    const text = t.textContent ?? "";
    if (t.querySelector("a")) {
      const parts = text.split(" · ");
      names = parts[0].split(" + ");
      facts = parts.slice(1);
    } else if (num(t, "y") < y0 && num(t, "x") >= x0)
      months.push({ week: Math.round((num(t, "x") - x0) / step), text });
  }
  const weeks = Math.max(...days.map((d) => d.week)) + 1;
  /* A year that starts on a saturday touches 54 weeks. The pattern has room
     for 53, so that one oldest day stays off the quilt. */
  const extra = Math.max(0, weeks - WEEKS);
  return {
    days: days
      .map((d) => ({ ...d, week: d.week - extra }))
      .filter((d) => d.week >= 0),
    months: months
      .map((m) => ({ ...m, week: m.week - extra }))
      .filter((m) => m.week >= 0),
    ramp,
    names,
    facts,
  };
}

export async function cached(): Promise<Calendar> {
  const { default: svg } = await import("./quilt.svg?raw");
  return read(svg);
}
