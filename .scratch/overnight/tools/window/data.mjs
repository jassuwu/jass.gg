/* Regenerates the two data tables the footer's window reads.
     node .scratch/overnight/tools/window/data.mjs <dir holding bsc5.dat>
   stars: Yale Bright Star Catalogue, 5th rev. ed. (Hoffleit & Warren 1991),
          http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz — public data.
   zones: the tz database's zone.tab and tzdata.zi — public domain.          */
import { readFileSync, writeFileSync } from "node:fs";

const dir = process.argv[2] ?? "/tmp/win-data";
const D = Math.PI / 180;
const LIMIT = 5.0;
const YEARS = 27; // J2000 → J2027, so sidereal time and catalogue share an equinox

/* ---- stars ---- */
const T = YEARS / 100;
const as = D / 3600;
const [ze, z, th] = [2306.2181 * T * as, 2306.2181 * T * as, 2004.3109 * T * as];
const stars = [];
for (const l of readFileSync(`${dir}/bsc5.dat`, "latin1").split("\n")) {
  const num = (a, b) => parseFloat(l.slice(a - 1, b));
  const mag = num(103, 107);
  if (!(mag <= LIMIT) || !l.slice(75, 77).trim()) continue;
  const ra = (num(76, 77) + num(78, 79) / 60 + num(80, 83) / 3600) * 15 * D;
  const de = (num(85, 86) + num(87, 88) / 60 + num(89, 90) / 3600) * D * (l[83] === "-" ? -1 : 1);
  const bv = num(110, 114);
  const A = Math.cos(de) * Math.sin(ra + ze);
  const B = Math.cos(th) * Math.cos(de) * Math.cos(ra + ze) - Math.sin(th) * Math.sin(de);
  const C = Math.sin(th) * Math.cos(de) * Math.cos(ra + ze) + Math.cos(th) * Math.sin(de);
  let r = Math.atan2(A, B) + z;
  if (r < 0) r += 2 * Math.PI;
  stars.push([r, Math.asin(C), mag, Number.isNaN(bv) ? 0.4 : bv]);
}
stars.sort((a, b) => a[2] - b[2]);
const buf = Buffer.alloc(stars.length * 6);
stars.forEach(([r, d, m, b], i) => {
  buf.writeUInt16LE(Math.round((r / (2 * Math.PI)) * 65535), i * 6);
  buf.writeUInt16LE(Math.round((d / Math.PI + 0.5) * 65535), i * 6 + 2);
  buf[i * 6 + 4] = Math.round((m + 1.5) * 38);
  buf[i * 6 + 5] = Math.round((Math.max(-0.4, Math.min(2.1, b)) + 0.4) * 100);
});
writeFileSync(
  "src/scripts/window/stars.ts",
  `/* ${stars.length} stars to magnitude ${LIMIT}, brightest first, six bytes each: right
   ascension and declination as uint16 (precessed to J2027), (V + 1.5) * 38,
   (B-V + 0.4) * 100. From the Yale Bright Star Catalogue, 5th revised edition
   (Hoffleit & Warren, 1991). Generated: .scratch/overnight/tools/window/data.mjs */
export const STARS =
  "${buf.toString("base64")}";
`,
);

/* ---- zones ---- */
const deg = (s) => {
  const m = /^([+-])(\d{2,3})(\d{2})(\d{2})?$/.exec(s);
  return Math.round((m[1] === "-" ? -1 : 1) * (+m[2] + +m[3] / 60));
};
const at = {};
for (const l of readFileSync("/usr/share/zoneinfo/zone.tab", "utf8").split("\n")) {
  if (!l || l[0] === "#") continue;
  const [, c, name] = l.split("\t");
  const m = /^([+-]\d+)([+-]\d+)$/.exec(c);
  at[name] = [deg(m[1]), deg(m[2])];
}
/* A zone is a principal city, and for India that city is Kolkata, an hour of
   sun east of most of the people who set their clocks by it. This is roughly
   the middle of them. */
at["Asia/Kolkata"] = [21, 79];
for (const l of readFileSync("/usr/share/zoneinfo/tzdata.zi", "utf8").split("\n")) {
  if (!l.startsWith("L ")) continue;
  const [, to, from] = l.split(" ");
  if (at[to] && !at[from] && from.includes("/") && !from.startsWith("Etc")) at[from] = at[to];
}
const areas = {};
for (const [n, [a, o]] of Object.entries(at)) {
  const i = n.indexOf("/");
  (areas[n.slice(0, i)] ??= []).push(`${n.slice(i + 1)}${a < 0 ? "" : "+"}${a}${o < 0 ? "" : "+"}${o}`);
}
const lines = Object.entries(areas).sort().map(([a, v]) => `  ${a}: "${v.sort().join(" ")}",`);
writeFileSync(
  "src/scripts/window/zones.ts",
  `/* Where each time zone's principal city is, to the degree: name, latitude,
   longitude. From the tz database (public domain), aliases included because
   browsers still answer with the old names. India is moved off Kolkata to the
   middle of its people. Generated: .scratch/overnight/tools/window/data.mjs */
export const ZONES: Record<string, string> = {
${lines.join("\n")}
};
`,
);
console.log(stars.length, "stars", buf.length, "bytes;", Object.keys(at).length, "zones");
