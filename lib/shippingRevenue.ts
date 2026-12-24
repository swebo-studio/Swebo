/**
 * What customers paid the shop for delivery, month by month — the fee on the
 * order (`Order.delivery`), which is already what was charged after free
 * shipping from promotions and coupons. Not what HFD charges the shop.
 *
 * Months follow Israel time and an order counts in the month it was placed.
 * A cancelled order was paid and then refunded, so what it paid is counted as
 * collected and its refund taken off again. The refund is the amount the admin
 * typed when cancelling (Order.refundAmount), or the whole order when there is
 * none (cancelled through HFD). An order cancelled before it was ever paid
 * (cancelledUnpaid) brought in nothing and counts nowhere.
 */

type CancelFields = { refundAmount?: number | null; cancelledUnpaid?: boolean };

/** What went back to the customer of a cancelled order that had paid `paid`. */
function refundOf(o: CancelFields, paid: number): number {
  return o.refundAmount == null ? paid : Math.max(0, o.refundAmount);
}

/** "YYYY-MM" */
export type MonthKey = string;

export interface ShippingMonth {
  /** Delivery fees of every order paid this month, cancelled ones included. */
  collected: number;
  /** Delivery fees of this month's orders that were cancelled afterwards. */
  refunded: number;
  /** Paid orders this month with a delivery fee above 0. */
  paidShippingCount: number;
}

const monthFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem",
  year: "numeric",
  month: "2-digit",
});

/** The Israel-time month a moment falls in, as "YYYY-MM". */
export function monthKey(date: Date): MonthKey {
  const parts = monthFormat.formatToParts(date);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  return `${y}-${m}`;
}

export function shippingByMonth(
  orders: ({ status: string; delivery: number; total: number; createdAt: Date } & CancelFields)[],
): Record<MonthKey, ShippingMonth> {
  const months: Record<MonthKey, ShippingMonth> = {};
  for (const o of orders) {
    if (o.status !== "paid" && o.status !== "cancelled") continue;
    if (o.status === "cancelled" && o.cancelledUnpaid) continue;
    const fee = o.delivery > 0 ? o.delivery : 0;
    const key = monthKey(o.createdAt);
    const m = (months[key] ??= { collected: 0, refunded: 0, paidShippingCount: 0 });
    m.collected += fee;
    // A partial refund goes to the items first; the fee only once it covers them
    if (o.status === "cancelled") {
      const paid = o.total > 0 ? o.total : 0;
      m.refunded += Math.min(fee, Math.max(0, refundOf(o, paid) - (paid - fee)));
    }
    else if (fee > 0) m.paidShippingCount += 1;
  }
  return months;
}

export interface EarningsMonth {
  /** Everything customers paid for orders placed this month (products,
   *  shipping, after discounts), cancelled orders included. */
  collected: number;
  /** What went back to customers for this month's cancelled orders (the refunds typed in). */
  refunded: number;
  /** Paid orders this month, not counting cancelled ones. */
  paidCount: number;
}

/** What the shop earned month by month — same rules as shippingByMonth. */
export function earningsByMonth(
  orders: ({ status: string; total: number; createdAt: Date } & CancelFields)[],
): Record<MonthKey, EarningsMonth> {
  const months: Record<MonthKey, EarningsMonth> = {};
  for (const o of orders) {
    if (o.status !== "paid" && o.status !== "cancelled") continue;
    if (o.status === "cancelled" && o.cancelledUnpaid) continue;
    const paid = o.total > 0 ? o.total : 0;
    const m = (months[monthKey(o.createdAt)] ??= { collected: 0, refunded: 0, paidCount: 0 });
    m.collected += paid;
    if (o.status === "cancelled") m.refunded += refundOf(o, paid);
    else m.paidCount += 1;
  }
  return months;
}
