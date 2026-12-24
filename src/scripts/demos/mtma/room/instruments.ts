/**
 * Everybody in the orchestra. The room is given them instead of asking for them,
 * so their half of three.js and the renderer's come as two files, side by side.
 */
import {
  bassoon,
  clarinet,
  flute,
  horn,
  oboe,
  trombone,
  trumpet,
  tuba,
} from "./blown";
import type { Kit, Rig } from "./kit";
import { strung } from "./strings";
import { cymbal, glock, harp, timpani } from "./struck";

export type Orchestra = Record<string, (kit: Kit) => Rig>;

export const INSTRUMENTS: Orchestra = {
  violins: (k) => strung("violins", k),
  violas: (k) => strung("violas", k),
  celli: (k) => strung("celli", k),
  basses: (k) => strung("basses", k),
  flute,
  oboe,
  clarinet,
  bassoon,
  horn,
  trumpet,
  trombone,
  tuba,
  harp,
  timpani,
  cymbal,
  glock,
};
