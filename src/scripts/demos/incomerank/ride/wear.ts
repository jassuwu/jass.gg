/**
 * wear.ts: what they put on this evening. Each row is top, bottom, over, accent, chosen to sit together.
 * None of them is the colour of skin, and none of them is the red that means you: a test looks.
 */
export const WEAR: Record<string, string[]> = {
  kurta: [
    "e8dcc2 f1ead9 6e2a4f b07a35",
    "2f5d6b ece2cd c98a2b e6b34a",
    "d0922b f0e6d0 5f2547 5a3a6b",
    "f2ece0 d9cdb4 2f4f4f 9b7b3f",
    "5b3a6b e9dfcc c08a3a d9a441",
    "7a9a7e efe6d3 5d3a52 e2c37a",
    "8a3f6e f0e4cf 2c4a5a e9b44c",
    "26364f e7dcc6 b98a3a d9b27a",
  ],
  sari: [
    "7d2458 963068 963068 e2ac3d",
    "1f6b63 24857a 24857a eab54a",
    "d99a24 e6aa35 e6aa35 6b2a5a",
    "5a2a6e 7a3b8f 7a3b8f e8b84f",
    "274b8a 2f5fae 2f5fae d8a23c",
    "0f5a44 187a5b 187a5b e0a83e",
    "dfe4e2 eef0ea eef0ea 3a7d80",
    "a83a80 c24f98 c24f98 f0c15c",
    "e8c14a f0d06a f0d06a 2c6e5a",
  ],
  plain: [
    "d79ab4 2f3e55 d9a441 f0e6d6",
    "e9e2d3 33415c 7d5a86 4f7f9b",
    "3d6b7d 40362f b9c8a8 e6b566",
    "d8a83c 2b3a4f 5a3a5c f3ead8",
    "6b3f6a 4d4a45 c9c08a f0d9a8",
    "4f7a5b 2d3038 d7ab5a f0e4c8",
    "f0ece2 5b6b7f 6a4a6f 2d4f6b",
    "8a6fa8 33343f e0cf8a f2e8da",
    "9aa548 5a5148 2f4d5c f3dcb0",
    "2d4a6b b8ae8a 8a5a8a e8dcc4",
    "b8c4c0 3a3f4c 5d7f95 d8a13f",
    "9fb7a8 4a5568 5a7a6e d9b05a",
  ],
  bright: [
    "f0b22e 1d5c7a 8a2f7b 2a8c7a",
    "e3971f f0c83c 2a6f6b 1f3f6e",
    "1f8a78 e8ab2f f0c04a 7a2f6b",
    "7b2d73 f0b23a 2f8f83 f3d25e",
    "2b62a8 e9b23a b8509a f4ead0",
    "c04f9a 24476b 7a2a6a f6cf56",
    "17635a 4f8fd0 edb547 f5e8cc",
  ],
  night: [
    "8fa6b8 a9bccb a88fb8 f0e6d8",
    "7f6f9c a99cc0 6b7a99 f3e6da",
    "6e7f9e 8b9bb5 b9c08a eee4d2",
    "b7b08f cbc5a8 5d7f86 f2ead6",
    "9a86ad b3a3c2 5f7f7a f0e2ea",
    "6f9a92 a9c4b8 5c6f8f d9b27a",
  ],
  school: [
    "f2f1ec 27375a 5f2a56 c9a33a",
    "e9eef2 4b2a45 2f4668 d8b04a",
    "f3efe4 2f5a48 7a4a6a d9b85a",
    "cfdde8 3a3f52 5a4f8a f0e2b0",
    "f4e6b8 3b2f52 2f6a72 a04f8a",
  ],
  indigo: ["34568a efe5cf d8a03c f2e2bd"],
  work: [
    "35557a 2f3a48 e0a72c e7dcc8",
    "6f7f5b 3b3a34 c9983a ead9b0",
    "cc992b 3c4a58 f0c04a 2d3440",
    "8c8f93 2e3f5a d9a23c 5f8fb0",
    "5a6f8f 4b4a46 35606b e8d6b4",
  ],
};
/** what the things over the names are made of, in the order the corners count them in, from 1 */
export const PAINTS: Record<string, string> = {
  card: "b48a5a",
  tape: "d9c594",
  leather: "ece6d8",
  dark: "24262b",
  spruce: "d29c55",
  rosewood: "573223",
  body: "7ea59b",
  rubber: "1d1e21",
  chrome: "c2c4c4",
  machine: "667a70",
  steel: "a4a9aa",
  film: "2b221e",
  cream: "e9dcc0",
  amber: "c98a35",
  seat: "a08d73",
};
/** every accent once: a figure says which of them is theirs */
export const ACCENTS = [
  ...new Set(
    Object.values(WEAR)
      .flat()
      .map((r) => r.split(" ")[3]),
  ),
];
/** which weaves each kind comes in: top, bottom, over. weave() in the shader knows the numbers; twelves are borders */
export const WEAVE: Record<string, [number[], number[], number[]]> = {
  indigo: [
    [36, 36, 36, 36],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  kurta: [
    [36, 44, 40, 37],
    [0, 0, 0, 0],
    [16, 12, 0, 16],
  ],
  sari: [
    [0, 5, 8, 0],
    [28, 24, 29, 32],
    [28, 24, 29, 32],
  ],
  plain: [
    [0, 1, 2, 3],
    [0, 0, 3, 0],
    [0, 3, 12, 7],
  ],
  bright: [
    [42, 6, 7, 5],
    [0, 16, 7, 28],
    [7, 19, 28, 12],
  ],
  night: [
    [1, 8, 0, 36],
    [1, 8, 0, 3],
    [3, 0, 15, 7],
  ],
  school: [
    [36, 0, 36, 0],
    [0, 0, 3, 0],
    [2, 0, 2, 0],
  ],
  work: [
    [0, 36, 3, 0],
    [0, 0, 0, 0],
    [0, 12, 0, 12],
  ],
};
/** too near the lantern's #df2f1b to be worn by anybody else */
export const isYou = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map(
      (k) => parseInt(hex.slice(k, k + 2), 16) / 255,
    ),
    hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    s = hi ? (hi - lo) / hi : 0;
  if (hi !== r || s < 0.45 || hi < 0.42) return false;
  const h = ((g - b) / (hi - lo || 1)) * 60;
  return h > -22 && h < 24;
};
