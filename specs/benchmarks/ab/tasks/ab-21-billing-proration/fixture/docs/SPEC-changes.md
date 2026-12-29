# Spec: changes in the middle of a period

New methods, all on the object returned by `createBilling`:

- `changeSubscription(id, { planId, quantity }, date)` (either field may be left out)
- `pause(id, date)`, `resume(id, date)`
- `cancel(id, date, { atPeriodEnd })`

## Dates and errors

1. For an active or trialing subscription, `date` must be inside the current period
   (`periodStart <= date < periodEnd`), else `BillingError` with code `invalid_date`. The caller
   runs `renewDue` first. Resuming needs `date >= pausedOn`.
2. An unknown subscription or plan is `not_found`. A quantity that is not a positive integer is
   `invalid_quantity`. A method that does not fit the status (pause a paused or canceled
   subscription, resume an active one, change a canceled one) is `invalid_state`. Pausing a trial
   is `invalid_state`.
3. A call that fails changes nothing.

## Upgrades and downgrades

4. The monthly value of a subscription is price × quantity, divided by 12 for yearly plans.
5. A change that raises the monthly value, or keeps it equal, applies at once. A change that
   lowers it is stored as `pendingChange` and applies at the next renewal, before that invoice is
   built. The subscription keeps its old plan and quantity until then.
6. A new change replaces any pending change. Fields that are left out are taken from the current
   subscription, not from the pending change. A change to the current plan and quantity clears the
   pending change and does nothing else.
7. Proration for a change that applies at once and keeps the interval: the unused share is
   (days from `date` to `periodEnd`) / (days in the period). Invoice now one `credit` line for the
   unused share of the old amount (negative) and one `charge` line for the unused share of the new
   amount. If both together are zero, issue nothing.
8. A change that applies at once and switches between monthly and yearly starts a new period at
   `date`, and the anchor day becomes the day of `date`. The invoice has the `credit` line for the
   unused share of the old amount and a `charge` line for the full new amount. A credit larger than
   the charge follows rule 12.
9. During a trial every change applies at once, costs nothing, and does not move the trial end.

## Pause, resume, cancel

10. `pause` adds the unused share of the current amount to the credit balance, issues no invoice,
    and sets status `paused`. A paused subscription never renews. A pending change is applied at
    the moment of pausing.
11. `resume` starts a new period at `date`, sets the anchor day to the day of `date`, and invoices
    the full amount at once.
12. Credit balance: `subscription.creditCents` (before tax, never negative). Every invoice uses it
    after its other lines, as a negative line of kind `balance`, up to the subtotal. When the other
    lines sum to less than zero, the invoice has subtotal 0 and tax 0: the line `balance` is
    positive and the difference is added to the credit balance. A renewal or resume invoice is
    issued even when its total is 0.
13. Changes while paused apply at once and cost nothing.
14. `cancel` with `atPeriodEnd: true` sets `cancelAt = periodEnd`; the subscription stays active
    and at renewal becomes `canceled` with no invoice. Without it, status becomes `canceled` at
    once and the unused share goes to the credit balance. A trial or a paused subscription that is
    canceled gets no credit. Canceling at once is allowed after a period-end cancel was scheduled.
15. An upgrade that applies at once also removes a scheduled period-end cancel.
