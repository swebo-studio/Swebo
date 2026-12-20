/**
 * How a manual order was paid (Order.paymentMethod). Website orders are paid
 * through Hyp and store none; cash on delivery is marked by codAmount.
 * Shared by the server and the admin's screens, so no server imports here.
 */
export const PAYMENT_METHODS = ["card", "cash", "bit", "paybox", "transfer"] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number];

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  card: "אשראי",
  cash: "מזומן",
  bit: "ביט",
  paybox: "פייבוקס",
  transfer: "העברה בנקאית",
};
