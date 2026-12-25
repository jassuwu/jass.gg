/**
 * origins.ts: what people look like where they live. For each country in who.json: whose families are there, in what shares, and how
 * light or dark they are. A figure draws one of those families first, and skin, hair, body and what they might be wearing all follow
 * from that one draw, so they agree with each other. Nothing here knows what anybody makes.
 *
 * It is an approximation, written down from census and survey shares as commonly published (and where a country doesn't count
 * this, from what is usually estimated), rounded, and simplified a great deal: eleven looks can't hold everybody alive. It is
 * only good for one thing, that a crowd out of these countries looks like a crowd out of these countries.
 */

/** Africa south of the Sahara; east and southeast Asia; south Asia; Europe; west Asia and north Africa; the first people of the Americas; Melanesia; the rest of the Pacific; and families that are mostly both American and European, or African and something else */
export const KIN = [
  "af",
  "as",
  "sa",
  "eu",
  "me",
  "am",
  "ml",
  "pa",
  "mx",
  "mf",
] as const;
export type Kin = (typeof KIN)[number];
/** skin where nothing else is said: the middle, and how far two in three people are from it at most. 0 to 9, as skinOf() in body.ts has them */
const SKIN: Record<Kin, [number, number]> = {
  af: [7.9, 0.6],
  as: [2.7, 0.6],
  sa: [5, 0.95],
  eu: [1.4, 0.55],
  me: [2.9, 0.75],
  am: [4.4, 0.6],
  ml: [7.4, 0.5],
  pa: [5, 0.6],
  mx: [3.4, 0.8],
  mf: [5, 1],
};
/** how light their hair can be: 0 is black, 1 is anything up to blond. Only on heads that aren't grey yet */
export const FAIR: Record<Kin, [number, number]> = {
  af: [0, 0.25],
  as: [0, 0.3],
  sa: [0, 0.3],
  eu: [0.3, 1],
  me: [0.05, 0.55],
  am: [0, 0.25],
  ml: [0, 0.3],
  pa: [0, 0.35],
  mx: [0, 0.5],
  mf: [0, 0.4],
};

/** "eu 84 1.6" is 84 in a hundred with a European family, their skin around 1.6. A third number says how far it spreads. They needn't add up to a hundred */
export const PLACES: Record<string, string> = {
  // south Asia
  IN: "sa 97 5 1.15, as 3 3.2",
  PK: "sa 86 4.3, me 14 3.4",
  BD: "sa 98.5 5.4, as 1.5 3.7",
  LK: "sa 100 6 .8",
  NP: "sa 78 4.7, as 22 3.7",
  BT: "as 68 3.8, sa 32 4.7",
  MV: "sa 100 5.7 .7",
  // east and southeast Asia
  CN: "as 100 2.1",
  JP: "as 100 1.8 .5",
  KR: "as 100 1.7 .5",
  MN: "as 100 3",
  ID: "as 98 4.3 .7, ml 2",
  PH: "as 99 4 .7, eu 1",
  VN: "as 100 3",
  TH: "as 100 3.5 .7",
  MY: "as 70 4.2, as 23 2.2, sa 7 5.8",
  LA: "as 100 3.8",
  TL: "as 65 5.2, ml 35 6.7",
  // the middle of Asia
  KZ: "as 75 2.8, eu 18 1.2, me 7 2.7",
  KG: "as 80 3, me 15 2.8, eu 5 1.2",
  UZ: "me 50 3, as 48 3, eu 2",
  TJ: "me 85 2.9, as 15 3",
  // west Asia and north Africa
  EG: "me 97 4 .85, af 3 6.9",
  IR: "me 100 2.7",
  TR: "me 100 2.2",
  IQ: "me 100 3.2",
  DZ: "me 98 2.9, af 2 6.8",
  YE: "me 97 4.4, af 3 7",
  MA: "me 95 3.3, af 5 6.8",
  SY: "me 100 2.5",
  TN: "me 98 2.8, af 2 6.8",
  JO: "me 100 3",
  LB: "me 100 2.3",
  IL: "me 65 2.7, eu 32 1.6, af 3 6.8",
  AZ: "me 100 2.3",
  GE: "me 100 1.9",
  AM: "me 100 2.2",
  AE: "sa 59 5, me 28 3.3, as 8 3.8, eu 3, af 2 7.4",
  QA: "sa 55 5, me 30 3.4, as 12 3.8, af 3 7.4",
  CY: "eu 90 2.1, me 5, sa 3, as 2",
  // Africa
  NG: "af 100 8",
  ET: "af 100 6.6 .7",
  CD: "af 100 8.1",
  TZ: "af 100 7.9",
  ZA: "af 81.5 7.3, mf 8.2 4.8, eu 7.4 1.6, sa 2.7 5.4",
  KE: "af 99.7 7.9, sa .3",
  SD: "af 78 7.4, me 22 5.4",
  UG: "af 100 8.1",
  AO: "af 97 8, mf 2, eu 1 1.8",
  MZ: "af 99.5 8.1, mf .5",
  GH: "af 100 8.1",
  MG: "mf 45 5.8, af 32 7.2, as 23 4.7",
  CI: "af 100 8.1",
  CM: "af 100 7.9",
  NE: "af 92 7.8, me 8 5.6",
  ML: "af 93 8, me 7 5.6",
  BF: "af 100 8.2",
  MW: "af 100 8",
  ZM: "af 100 8",
  TD: "af 88 8.2, me 12 6",
  SN: "af 100 8.5",
  ZW: "af 100 7.9",
  BJ: "af 100 8.2",
  RW: "af 100 7.9",
  BI: "af 100 7.9",
  SS: "af 100 8.7 .4",
  TG: "af 100 8.2",
  SL: "af 100 8.3",
  CG: "af 100 8",
  LR: "af 100 8.2",
  CF: "af 100 8.2",
  MR: "af 65 8, me 35 5.1",
  NA: "af 87 7.6, mf 7 4.6, eu 6 1.5",
  GM: "af 100 8.4",
  GA: "af 100 8",
  BW: "af 97 7.1, eu 3 1.6",
  LS: "af 100 7.2",
  GW: "af 100 8.3",
  GQ: "af 100 8",
  SZ: "af 100 7.4",
  DJ: "af 95 6.9, me 5 4.6",
  KM: "af 85 7.2, me 15 5",
  CV: "mf 71 5.6, af 28 7.6, eu 1",
  ST: "af 72 7.9, mf 28 6",
  SC: "mf 60 6, af 31 7.5, sa 5, eu 4 1.8",
  MU: "sa 67 5.7, af 14 7.4, mf 14 5.8, as 3, eu 2 1.9",
  // Europe
  RU: "eu 87 1.2, me 7 2.3, as 6 2.6",
  DE: "eu 87 1.1, me 9 2.6, as 1.5, af 1.5 7.5, sa 1",
  GB: "eu 83 1.1, sa 8 4.7, af 4 7.6, as 2, mf 2 4.6, me 1",
  FR: "eu 84 1.5, me 9 3, af 5 7.8, as 1.5, mf 1.5 5",
  IT: "eu 94 1.8, me 2.5, af 1.3, as 1.2, sa 1",
  ES: "eu 90 1.8, mx 5, me 3 3.2, af 1, as 1",
  UA: "eu 100 1.1",
  PL: "eu 100 1",
  RO: "eu 95 1.5, sa 5 4",
  NL: "eu 82 1, me 6, as 4 3.6, mf 3 5.4, af 3 7.6, sa 2",
  BE: "eu 85 1.2, me 8 3, af 5 7.8, as 2",
  CZ: "eu 98 1, sa 1 4, as 1",
  PT: "eu 94 1.9, mf 3 5, af 2 7.7, sa 1",
  SE: "eu 84 .8, me 10 2.8, af 3 7, as 2, sa 1",
  GR: "eu 97 2, me 2, sa 1 4.6",
  HU: "eu 93 1.3, sa 7 4",
  AT: "eu 90 1.1, me 8 2.5, as 1, af 1",
  BY: "eu 100 1",
  CH: "eu 91 1.2, me 4 2.6, af 2, as 2, sa 1",
  RS: "eu 97 1.6, sa 3 4",
  BG: "eu 88 1.6, me 8 2.3, sa 4 4",
  DK: "eu 91 .8, me 5 2.8, as 2, af 1.5 7, sa .5",
  FI: "eu 97 .7, me 1, af 1 7, as 1",
  NO: "eu 89 .8, me 4 2.8, af 3 7, as 3, sa 1",
  SK: "eu 93 1.1, sa 7 4",
  IE: "eu 93 .8, sa 2.5, as 2, af 2, me .5",
  HR: "eu 100 1.4",
  BA: "eu 100 1.4",
  LT: "eu 100 .9",
  MD: "eu 100 1.3",
  AL: "eu 100 1.8",
  SI: "eu 100 1.2",
  LV: "eu 100 .9",
  MK: "eu 90 1.7, me 7 2.3, sa 3 4",
  EE: "eu 100 .8",
  LU: "eu 94 1.3, af 3, me 2, as 1",
  ME: "eu 100 1.6",
  MT: "eu 93 2.1, me 2, as 3, af 1, sa 1",
  IS: "eu 97 .6, as 2, mf 1",
  // the Americas
  US: "eu 60 1.4, mx 17 3, af 12 6.8 .9, as 5.5 2.6, mf 2.5, sa 1.7, me 1.3, am 1",
  CA: "eu 69 1.3, as 12 2.7, sa 7 4.8, am 5 3.8, af 4 7.3, me 3, mx 1.5",
  MX: "mx 67 3.6, am 21 4.5, eu 11 2, mf 1",
  BR: "mf 45 4.5 1.1, eu 43.5 2, af 10 7.2 .8, am .8, as .7",
  CO: "mx 56 3.5, eu 27 2.2, mf 8 5.2, af 4.5 7.6, am 4.5 4.6",
  AR: "eu 74 2, mx 23 3.4, am 3 4.4",
  PE: "mx 61 3.7, am 27 4.6, eu 6 2.1, mf 3 5.6, af 1 7.4, as 1",
  CL: "eu 48 2.2, mx 39 3.2, am 13 4",
  GT: "mx 55 3.7, am 43 4.7, eu 2 2.1",
  EC: "mx 85 3.8, am 7.5 4.6, mf 4 5.6, eu 2.5 2.1, af 1.5 7.5",
  BO: "mx 52 3.9, am 43 4.6, eu 5 2.2",
  PY: "mx 93 3.1, eu 5 1.9, am 2 4.4",
  HN: "mx 90 3.7, am 7 4.6, mf 2, eu 1",
  NI: "mx 69 3.6, eu 17 2.2, mf 9 5.6, am 5 4.6",
  SV: "mx 86 3.6, eu 13 2.2, am 1",
  CR: "eu 45 2.3, mx 45 3.2, mf 7, am 3",
  PA: "mx 58 3.7, am 17 4.6, mf 11 5.6, eu 7 2.1, af 6 7.4, as 1",
  UY: "eu 87 1.9, mx 5, mf 6 4.8, af 2 7.2",
  BZ: "mx 52 3.8, mf 25 6, am 11 4.7, af 6 7.8, eu 4 1.2, sa 2",
  DO: "mf 70 5 .9, af 16 7.4, eu 14 2.2",
  HT: "af 95 7.9, mf 5 5.8",
  JM: "af 92 7.6, mf 6.5 5.8, sa .8, eu .4, as .3",
  TT: "sa 38 5.7, af 36 7.5, mf 25 6, eu .6, as .4",
  BB: "af 93 7.5, mf 3, eu 3 1.6, sa 1",
  LC: "af 86 7.7, mf 11 6, sa 2.5, eu .5",
  GD: "af 83 7.7, mf 14 6, sa 2.5, eu .5",
  GY: "sa 40 5.8, af 30 7.6, mf 20 6, am 10 4.6",
  SR: "af 37 7.9, sa 27 5.7, as 15 4.1, mf 14 6, am 4 4.7, eu 1",
  // the Pacific
  AU: "eu 77 1.3, as 11 2.6, sa 5 4.8, ml 3.5 6.2 1, me 2.5, pa 1",
  PG: "ml 100 7.4 .7",
  SB: "ml 96 7.9, pa 4",
  VU: "ml 100 7.6",
  FJ: "ml 60 6.6 .6, sa 35 5.5, pa 3, eu 1, as 1",
  FM: "pa 100 5.2",
  KI: "pa 100 5.3",
  MH: "pa 100 5.2",
  NR: "pa 100 5.2",
  TO: "pa 100 4.8",
  TV: "pa 100 5",
  WS: "pa 98 4.9, eu 2",
};

/* ── what some people somewhere put on of an evening ── */
export type Worn =
  | "sari"
  | "tunic"
  | "turban"
  | "cap"
  | "scarf"
  | "wrap"
  | "gele"
  | "diya"
  | "sujud";
/** families, a colon and countries. Whoever isn't in a line never wears it, and in every one of these countries most people have a shirt on, or a dress, or trousers. The number is how readily it happens, against a shirt */
const WORN: Record<Worn, string[]> = {
  sari: ["1 sa: IN BD LK", ".6 sa: NP MU", ".15 sa: FJ TT GY SR"],
  tunic: [
    "1 sa,me: PK BD NP",
    ".7 sa: IN",
    ".8 af,me: NG NE ML SN GM GN BF TD SD MR",
    ".3 af: SL CI GH CM BJ TG GW",
    ".3 as: MY ID",
  ], // a long shirt over loose trousers
  turban: [".5 sa: IN PK", ".25 sa: GB CA", ".5 af,me: NE ML TD SD MR"],
  cap: [
    "1 af,me: NG NE ML SN GM BF TD SD MR",
    ".4 af: SL CI GH CM BJ TG GW LR KE TZ KM DJ ET UG MW MZ",
    ".5 as: ID MY",
    ".6 sa: PK BD MV",
    ".2 sa: IN LK",
    ".8 me,as: UZ TJ KG",
    ".5 me: EG MA YE SY IQ DZ TN JO TR AZ",
  ],
  scarf: [
    "1 me: EG IR IQ DZ YE MA SY JO SD AE QA NE ML TD MR DJ KM",
    ".5 me: TR TN IL LB UZ TJ KG",
    ".15 me: AZ KZ RU DE FR GB NL BE SE DK NO AT CH IT ES BG MK CA US AU",
    "1 as: ID MY",
    "1 sa: PK MV",
    ".7 sa: BD",
    ".2 sa: IN LK AE QA GB MU",
    ".3 as: UZ KG TJ TL",
    ".8 af: NE ML SN GM SD TD MR DJ KM BF",
    ".5 af: NG SL",
    ".25 af: ET TZ CI CM GH BJ TG GW KE UG MZ LR",
    ".05 eu: BA AL MK",
  ],
  wrap: [
    "1 af,mf: NG CD TZ KE UG AO MZ GH MG CI CM NE ML BF MW ZM TD SN ZW BJ RW BI SS TG SL CG LR CF GM GA GW GQ ST ZA LS SZ BW NA KM CV",
    ".5 af,mf: ET SD DJ MR HT",
    ".12 af,mf: JM US BR TT SR GD LC BB GY FR GB",
  ],
  gele: ["1 af: NG", ".5 af: BJ TG GH SN GM CI CM SL LR ML BF NE"],
  diya: [
    "1 sa: IN NP MU",
    ".4 sa: LK FJ TT GY SR",
    ".12 sa: BD AE MY GB US CA",
  ], // the evening lamp
  sujud: [
    "1 me,sa,as,af: EG IR IQ DZ YE MA SY JO SD AE QA PK BD MV ID MY TR TN UZ TJ KG AZ NE ML SN GM TD MR DJ KM BF",
    ".5 af,me: NG SL GW ET CI TZ LB IL KZ",
    ".2 af,me,sa,as: IN KE UG GH CM BJ TG MW MZ LR RU DE FR GB NL BE SE BG MK LK MU",
  ], // forehead to the floor
};

/* ── who could be whom ── */
/** how well a way of doing hair, or a beard, goes with a family: 1 like anybody, 0 never */
const HAIR: Record<string, Partial<Record<Kin, number>>> = {
  crop: {},
  buzz: {},
  bald: {},
  wisps: {},
  none: {},
  short: { af: 0.6, ml: 0.6 },
  bun: { af: 0.8 },
  topbun: {},
  pigtails: { af: 0.7, ml: 0.5 },
  side: { af: 0, ml: 0, mf: 0.4 },
  mop: { af: 0, ml: 0, mf: 0.4 },
  bob: { af: 0.1, ml: 0, mf: 0.3, pa: 0.4, sa: 0.6 },
  long: { af: 0.08, ml: 0, mf: 0.35 },
  tail: { af: 0.3, ml: 0.15, mf: 0.8 },
  braid: { af: 0.6, ml: 0.3 },
  curls: { as: 0, am: 0, sa: 0.25, mx: 0.4, eu: 0.5, me: 0.6, pa: 0.6 },
  afro: { as: 0, am: 0, sa: 0, mx: 0, eu: 0, me: 0, pa: 0, mf: 0.6 },
  rows: { as: 0, am: 0, sa: 0, mx: 0, eu: 0, me: 0, pa: 0, ml: 0.1, mf: 0.4 },
  puffs: { as: 0, am: 0, sa: 0, mx: 0, eu: 0, me: 0, pa: 0, mf: 0.6 },
};
const BEARD: Record<string, Partial<Record<Kin, number>>> = {
  full: { as: 0, am: 0, pa: 0.4, mx: 0.8 },
  long: { as: 0, am: 0, pa: 0.3 },
  moustache: { as: 0.4, am: 0.6 },
  stubble: { as: 0.5, am: 0.5 },
};
/** what of somebody says where they could be from. people.json has it for each of them */
export interface Style {
  hairdo?: string;
  second?: string;
  beard?: string;
  worn?: Worn[];
}

/** the families of a country: each with its share of the people there, adding up to one, and its skin */
export interface Family {
  kin: Kin;
  share: number;
  skin: [number, number];
}
const once = new Map<string, Family[]>();
export function familiesOf(iso2: string): Family[] {
  let f = once.get(iso2);
  if (f) return f;
  const line = PLACES[iso2];
  if (!line) throw new Error("nobody has said who lives in " + iso2);
  f = line.split(",").map((t) => {
    const [k, share, mid, wide] = t.trim().split(" "),
      kin = k as Kin;
    if (!SKIN[kin]) throw new Error(`${iso2}: ${t}`);
    return {
      kin,
      share: +share,
      skin: [mid ? +mid : SKIN[kin][0], wide ? +wide : SKIN[kin][1]] as [
        number,
        number,
      ],
    };
  });
  const all = f.reduce((a, q) => a + q.share, 0);
  for (const q of f) q.share /= all;
  once.set(iso2, f);
  return f;
}
/** "sari sa IN" → how readily */
const readily = new Map<string, number>();
for (const [w, l] of Object.entries(WORN))
  for (const t of l) {
    const [head, to] = t.split(": "),
      [much, kins] = head.split(" ");
    for (const k of kins.split(","))
      for (const c of to.split(" ")) {
        const at = `${w} ${k} ${c}`;
        if (!readily.has(at)) readily.set(at, +much);
      }
  }
export const wears = (w: Worn, kin: Kin, iso2: string) =>
  readily.get(`${w} ${kin} ${iso2}`) ?? 0;
/** could somebody with this family, from this country, look like that: 0 never, 1 as well as anybody */
export function suits(o: Style, kin: Kin, iso2: string): number {
  let w = 1;
  for (const h of [o.hairdo, o.second])
    if (h) {
      const row = HAIR[h];
      if (!row) throw new Error("no such hair: " + h);
      w *= row[kin] ?? 1;
    }
  if (o.beard) w *= BEARD[o.beard][kin] ?? 1;
  if (o.worn) w *= Math.min(...o.worn.map((c) => wears(c, kin, iso2)));
  return w;
}
/** one person out of a country: `a` picks the family, `b` how light or dark they are for it, `c` their hair. All three from 0 to 1, and always the same person for the same three. Skin is 0 to 9, hair 0 to 1 */
export function somebody(
  iso2: string,
  a: number,
  b: number,
  c: number,
): { family: number; tone: number; hair: number } {
  const all = familiesOf(iso2);
  let k = 0,
    r = a;
  while (k < all.length - 1 && (r -= all[k].share) >= 0) k++;
  const { kin, skin } = all[k];
  const g =
      Math.log(
        Math.max(1e-3, Math.min(1 - 1e-3, b)) /
          (1 - Math.max(1e-3, Math.min(1 - 1e-3, b))),
      ) / 1.7,
    [lo, hi] = FAIR[kin]; // near enough a bell
  return {
    family: k,
    tone: Math.max(
      0.2,
      Math.min(8.95, skin[0] + Math.max(-2.2, Math.min(2.2, g)) * skin[1]),
    ),
    hair: lo + (hi - lo) * c,
  };
}

/* ── which part of the world a country is in, for keeping count ── */
const PARTS: [string, string][] = [
  [
    "Africa",
    "NG ET CD TZ ZA KE SD UG AO MZ GH MG CI CM NE ML BF MW ZM TD SN ZW BJ RW BI SS TG SL CG LR CF MR NA GM GA BW LS GW GQ SZ DJ KM CV ST SC MU",
  ],
  ["South Asia", "IN PK BD LK NP BT MV"],
  ["East and Southeast Asia", "CN JP KR MN ID PH VN TH MY LA TL"],
  [
    "West and Central Asia, North Africa",
    "EG IR TR IQ DZ YE MA SY TN JO LB IL AZ GE AM AE QA KZ KG UZ TJ",
  ],
  [
    "Europe",
    "RU DE GB FR IT ES UA PL RO NL BE CZ PT SE GR HU AT BY CH RS BG DK FI NO SK IE HR BA LT MD AL SI LV MK EE LU ME MT IS CY",
  ],
  [
    "Latin America and the Caribbean",
    "MX BR CO AR PE CL GT EC BO PY HN NI SV CR PA UY BZ DO HT JM TT BB LC GD GY SR",
  ],
  [
    "North America, Australia, the Pacific",
    "US CA AU PG SB VU FJ FM KI MH NR TO TV WS",
  ],
];
export const REGIONS = PARTS.map((p) => p[0]);
const part = new Map(
  PARTS.flatMap(([name, l]) =>
    l.split(" ").map((c) => [c, name] as [string, string]),
  ),
);
export const regionOf = (iso2: string) => {
  const p = part.get(iso2);
  if (!p) throw new Error("which part of the world is " + iso2);
  return p;
};
