import { toLocal } from './zone.js';

const wallMs = (local) => Date.parse(`${local}:00.000Z`);

/** UTC instant of a wall-clock time: gaps move later, repeated times take the first. */
export function toInstant(local, zone) {
  const wall = wallMs(local);
  const offsetAt = (ms) => wallMs(toLocal(ms, zone)) - ms;
  const offsets = [offsetAt(wall - 86_400_000), offsetAt(wall + 86_400_000)];
  const matches = offsets.map((o) => wall - o).filter((ms) => toLocal(ms, zone) === local);
  return matches.length ? Math.min(...matches) : wall - offsets[0];
}
