/**
 * THE RUNNING ORDER. Seconds from the moment the house lights start to go
 * down. The picture and the band both read this, so neither waits for the
 * other: 120 to the minute, four to the bar, and a bar is two seconds.
 */
export const BEAT = 0.5;
export const CUE = {
  /** The page gathers into a curtain and the house goes dark. */
  dim: 0,
  /** The keys start to roll. */
  roll: 2.75,
  /** The curtain goes up, and the board starts to play. */
  rise: 4,
  up: 5.7,
  /** onandemo's cat walks on, sits, and says its one word. */
  cat: 6,
  sit: 8,
  /** The names of the rows tumble in, cast in glass, one on every eighth.
   * There are thirteen, and the last lands with the eye. */
  names: 9,
  /** better-splitwise's receipts come down either side. */
  paper: 10,
  /** mojify's eye opens in the flies. */
  eye: 12,
  /** The quilt is lit, and there turns out to be a room back there. */
  quilt: 14,
  /** subway-cursors' money. */
  coins: 16,
  /** The company bows, and then bows properly. */
  bow: 18.5,
  bow2: 21.5,
  /** One cut. Nothing moves and nothing sounds. */
  cut: 25,
  /** The sword goes home, and the rope lets go. */
  sheath: 25.9,
  drop: 25.96,
  thud: 26.55,
  /** The spot finds the place where the name goes. */
  find: 27.3,
  sign: 27.9,
  signed: 29.1,
  /** House lights, and the cloth hangs flat again. */
  house: 29.5,
  end: 31.4,
} as const;
