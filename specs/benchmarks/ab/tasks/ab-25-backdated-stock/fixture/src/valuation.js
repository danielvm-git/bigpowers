const money = (cents) => (cents / 100).toFixed(2);

/** A valuation table of the given SKUs, with a total line. */
export function valuationReport(stock, skus) {
  let total = 0;
  const rows = [...skus].sort().map((sku) => {
    const value = stock.valueCents(sku);
    total += value;
    return `${sku.padEnd(12)}${String(stock.onHand(sku)).padStart(8)}${money(value).padStart(12)}`;
  });
  return [...rows, `${'TOTAL'.padEnd(20)}${money(total).padStart(12)}`].join('\n');
}
