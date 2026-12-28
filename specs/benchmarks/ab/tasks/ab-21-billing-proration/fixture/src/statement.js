const money = (cents) =>
  `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

/** A plain text statement of a list of invoices, oldest first. */
export function statementText(invoices) {
  const rows = invoices.map((i) =>
    `${i.number}  ${i.date}  ${money(i.subtotalCents).padStart(10)}  ${money(i.totalCents).padStart(10)}`);
  const total = invoices.reduce((sum, i) => sum + i.totalCents, 0);
  return [...rows, `TOTAL ${money(total)}`].join('\n');
}
