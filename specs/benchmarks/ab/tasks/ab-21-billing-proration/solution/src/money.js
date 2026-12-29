/** num / den rounded to whole cents, ties to the even neighbour. den is positive. */
export function divideCents(num, den) {
  const floor = Math.floor(num / den);
  const twice = 2 * (num - floor * den);
  if (twice > den) return floor + 1;
  if (twice < den) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}
