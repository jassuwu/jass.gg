/* Bakes the near side of the moon into one grey strip: albedo, then the ground's
   slope east and north. Three 192px squares, orthographic, north up.
     node .scratch/overnight/tools/window/moon.mjs <dir>
   Sources: NASA's Scientific Visualization Studio, CGI Moon Kit
   (svs.gsfc.nasa.gov/4720), LROC colour and LOLA elevation. Public domain.  */
import sharp from "sharp";
const dir = process.argv[2] ?? "/tmp/win-data";
const N = 192;
const load = async (f) => {
  const { data, info } = await sharp(`${dir}/${f}`).greyscale().raw().toBuffer({ resolveWithObject: true });
  return (lon, lat) => {
    const x = (((lon / 360 + 0.5) % 1) + 1) % 1 * info.width - 0.5;
    const y = Math.max(0, Math.min(info.height - 1.001, (0.5 - lat / 180) * info.height - 0.5));
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const at = (a, b) => data[(b * info.width + ((a + info.width) % info.width)) * info.channels];
    const [u, v] = [x - i, y - j];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
};
const albedo = await load("moon_color.jpg");
const height = await load("moon_dem.jpg");
const out = Buffer.alloc(N * 3 * N);
const R = 180 / Math.PI;
for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
    let x = ((i + 0.5) / N) * 2 - 1, y = 1 - ((j + 0.5) / N) * 2;
    const r = Math.hypot(x, y);
    if (r > 0.985) { x *= 0.985 / r; y *= 0.985 / r; }
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    const lat = Math.asin(y) * R, lon = Math.atan2(x, z) * R;
    const s = 0.5, k = 1 / Math.max(0.2, Math.cos(lat / R));
    const gx = height(lon + s * k, lat) - height(lon - s * k, lat);
    const gy = height(lon, lat + s) - height(lon, lat - s);
    const out_ = r > 1.03; // past the limb, flat grey compresses to nothing
    const put = (n, v) => (out[j * N * 3 + n * N + i] = Math.max(0, Math.min(255, v)));
    put(0, out_ ? 170 : albedo(lon, lat)); put(1, out_ ? 128 : 128 + gx * 7); put(2, out_ ? 128 : 128 + gy * 7);
  }
let lo = 255, hi = 0;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = out[j * N * 3 + i]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N * 3 + i] = ((out[j * N * 3 + i] - lo) / (hi - lo)) * 255;
const img = sharp(out, { raw: { width: N * 3, height: N, channels: 1 } });
await img.clone().webp({ quality: 46, effort: 6 }).toFile("src/scripts/window/moon.webp");
await img.png().toFile("/tmp/win-data/moon.png");
console.log("albedo", lo, hi);
