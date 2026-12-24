import type { Arrival, Begin, End, Stop, Stroke } from "./types";

/**
 * Reads a reply the way someone sight-reading would: not for what it says, for
 * how it moves. Takes Arrivals (text), gives Strokes (no text).
 *
 * Runs in the tab. The two ends of the sentence being written are the only text
 * it keeps, and only until the sentence ends.
 */

const RANK: Record<Stop, number> = {
  none: 0,
  word: 1,
  clause: 2,
  line: 3,
  sentence: 4,
  question: 5,
};

/** Words an English question opens with. A guess, corrected by the "?" itself. */
const ASKS =
  /^(?:so |and |but |or |now |ok(?:ay)?,? |also,? )?(?:what|why|how|who|whom|whose|when|where|which|is|are|am|was|were|do|does|did|can|could|would|will|shall|should|have|has|had|may|might|want me to|shall we|ready to|any )\b/i;

/** Dots that don't end anything: e.g. i.e. vs. Dr. 3. U.S. */
const NOT_AN_END =
  /^\d{1,3}\.$|(?:^|[\s(])(?:e\.g|i\.e|vs|cf|approx|mr|mrs|ms|dr|st|fig|[b-hj-z])\.$/i;

const CLAUSE = /[,;:—–)、，；：،؛]$/;
const CLOSERS = /["'”’)\]*_`」』）】]+$/;
/** Full stops and question marks, wherever you learned to write. */
const ENDS = /[!…。！｡।॥۔]$/;
const ASKED = /[?？؟]$/;
/** Scripts written without spaces still have places to breathe. */
const BITS =
  /\s+|[^\s。！？｡।॥、，；：]+[。！？｡।॥、，；：」』）】]*|[。！？｡।॥、，；：」』）】]+/g;
const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/g;

/** How it opens is in the first few words, how it closes in the last. A log with no full stop in it can run to megabytes. */
const HEAD = 120;
const TAIL = 64;

/** Two wide characters are about a word. */
function countWords(text: string): number {
  const wide = text.match(WIDE)?.length ?? 0;
  const rest = text
    .replace(WIDE, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return rest + Math.ceil(wide / 2);
}

const indentOf = (line: string): number =>
  Math.floor(
    (/^[ \t]*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0) / 2,
  );

function hash(str: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export class Reader {
  private block = -1;
  private blocks = 0;
  private sentences = 0;
  /** The sentence under way: how it began, how it's going, and how long it is. */
  private head = "";
  private tail = "";
  private size = 0;
  private total = 0;
  private line = "";
  private fresh = true;
  private lastAsked = false;
  private count = 0;

  constructor(
    readonly stream: string,
    private readonly from = "",
    private readonly seed = 0,
  ) {}

  begin(at: number): Begin {
    return {
      type: "begin",
      stream: this.stream,
      at,
      from: this.from,
      seed: this.seed,
    };
  }

  end(at: number, how: End["how"]): End {
    return { type: "end", stream: this.stream, at, how, asked: this.lastAsked };
  }

  read(a: Arrival): Stroke | null {
    if (a.text.length === 0) return null;
    const code = a.place === "code";

    const opens = a.block !== this.block;
    if (opens) {
      this.block = a.block;
      this.blocks += 1;
      this.sentences = 0;
      this.forget();
      this.line = "";
      this.fresh = true;
    }

    // Leading whitespace alone is layout, not a sound. Keep it for the indent.
    if (!code && this.size === 0 && a.text.trim() === "" && !opens) {
      return null;
    }

    const begins = this.fresh;
    const sofar = code ? this.line.length : this.size;
    const asking =
      !code &&
      ASKS.test(
        (this.size < HEAD
          ? this.head + a.text.slice(0, HEAD)
          : this.head
        ).trimStart(),
      );

    let stop = "none" as Stop;
    let past = 0;
    const strongest = (s: Stop, tail: number): void => {
      if (RANK[s] >= RANK[stop]) {
        stop = s;
        past = tail;
      }
    };

    let lines = 0;
    let indent = 0;
    if (code) {
      const parts = a.text.split("\n");
      lines = parts.length - 1;
      const last = parts[parts.length - 1] ?? "";
      // The indent of the first line in here with something on it.
      const seen = [this.line + (parts[0] ?? ""), ...parts.slice(1)];
      indent = indentOf(
        seen.find((l) => l.trim() !== "") ?? seen[seen.length - 1]!,
      );
      this.line = lines > 0 ? last : this.line + last;
      if (lines > 0) strongest("line", last.length);
      else if (/\s$/.test(a.text)) strongest("word", 0);
      this.fresh = lines > 0 && last.length === 0;
      if (lines > 0) this.lastAsked = false;
    } else {
      // Walk the words, so a boundary in the middle of a big piece counts.
      const text = a.text;
      let i = 0;
      const re = new RegExp(BITS);
      this.fresh = false;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        const bit = m[0];
        i = m.index + bit.length;
        const tail = text.length - i;
        if (/^\s/.test(bit)) {
          strongest("word", tail);
          this.say(" ");
          continue;
        }
        if (this.lastAsked && /[\p{L}\p{N}]/u.test(bit)) this.lastAsked = false;
        this.say(bit);
        const bare = this.tail.trimStart().replace(CLOSERS, "");
        // A dot at the very end of a piece may be "3." of "3.14"; the next
        // piece would tell, but a note can't wait for it.
        if (ASKED.test(bare)) {
          strongest("question", tail);
          this.finish(true);
        } else if (
          ENDS.test(bare) ||
          (bare.endsWith(".") && !NOT_AN_END.test(bare))
        ) {
          strongest("sentence", tail);
          this.finish(false);
        } else if (CLAUSE.test(bit) || bit === "-") {
          strongest("clause", tail);
        }
      }
      if (this.tail.trim() === "")
        this.fresh = stop === "sentence" || stop === "question";
    }

    const stroke: Stroke = {
      type: "stroke",
      stream: this.stream,
      at: a.at,
      chars: a.text.length,
      words: countWords(a.text),
      lines,
      place: a.place,
      level: a.level,
      ordinal: a.ordinal,
      opens,
      begins,
      stop,
      past,
      indent,
      asking,
      sentence: this.sentences,
      block: this.blocks - 1,
      sofar,
      total: this.total,
      grain: hash(a.text, this.count++ ^ this.seed),
    };
    this.total += a.text.length;
    if (stop === "sentence" || stop === "question") this.sentences += 1;
    return stroke;
  }

  private finish(asked: boolean): void {
    this.lastAsked = asked;
    this.forget();
  }

  private say(bit: string): void {
    if (this.head.length < HEAD) this.head = (this.head + bit).slice(0, HEAD);
    this.tail = (this.tail + bit.slice(-TAIL)).slice(-TAIL);
    this.size += bit.length;
  }

  private forget(): void {
    this.head = this.tail = "";
    this.size = 0;
  }
}
