import { divideCents } from './money.js';

export function createInvoiceBook(taxRates) {
  const invoices = [];

  function applyBalance(subscription, lines) {
    const before = lines.reduce((sum, line) => sum + line.amountCents, 0);
    const used = before < 0 ? before : Math.min(subscription.creditCents, before);
    if (used === 0) return lines;
    subscription.creditCents -= used;
    return [...lines, { kind: 'balance', amountCents: -used }];
  }

  function issue(subscription, date, rawLines) {
    const lines = applyBalance(subscription, rawLines);
    const subtotalCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    const basisPoints = taxRates[subscription.country] ?? 0;
    const taxCents = divideCents(subtotalCents * basisPoints, 10_000);
    const invoice = {
      number: `INV-${String(invoices.length + 1).padStart(4, '0')}`,
      subscriptionId: subscription.id,
      date,
      lines,
      subtotalCents,
      taxCents,
      totalCents: subtotalCents + taxCents,
    };
    invoices.push(invoice);
    return invoice;
  }

  const list = (subscriptionId) => invoices.filter((i) => i.subscriptionId === subscriptionId);
  return { issue, list };
}
