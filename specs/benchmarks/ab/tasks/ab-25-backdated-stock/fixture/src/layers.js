/** FIFO cost layers of one SKU. */
export function createLayers() {
  const layers = [];

  const quantity = () => layers.reduce((n, l) => n + l.qty, 0);
  const value = () => layers.reduce((n, l) => n + l.qty * l.unitCents, 0);
  const add = (qty, unitCents) => { if (qty) layers.push({ qty, unitCents }); };

  /** Remove `qty` units, oldest first, and return their cost. The caller checks there are enough. */
  function take(qty) {
    let left = qty;
    let cost = 0;
    while (left > 0) {
      const used = Math.min(left, layers[0].qty);
      cost += used * layers[0].unitCents;
      layers[0].qty -= used;
      left -= used;
      if (!layers[0].qty) layers.shift();
    }
    return cost;
  }

  return { add, take, quantity, value };
}
