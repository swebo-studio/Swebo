import { prisma } from "@/lib/db";
import { PAYMENT_METHOD_LABEL } from "@/lib/paymentMethods";

/**
 * The admin's to-do notepad (the chat icon in the admin's top bar,
 * components/AdminTasks): what is left to do outside the site after an action
 * taken in it. The site writes every note; an admin only ticks it off.
 *
 * Notes come from:
 * - cancelling an order (lib/orderCancel): refund the customer; cancel the HFD
 *   shipment if one was opened and not yet delivered
 * - editing a paid order's total (lib/orderEdit): charge or refund the
 *   difference — repeated edits keep one note with the running difference
 * - editing an order already sent to HFD: update the shipment there
 * - approving or releasing a cash-on-delivery order (lib/fulfillOrder): open
 *   its HFD shipment with the cash collection
 * - opening an exchange (lib/exchanges): arrange the returned item's pickup,
 *   and settle a price difference between what goes back and what is sent;
 *   cancelling one whose HFD shipment HFD would not cancel
 *
 * A note whose subject goes away closes itself ("auto"): the pickup once the
 * return is received, an exchange's notes when it is cancelled, an order's
 * shipment notes when it is cancelled.
 *
 * Every write takes the caller's transaction where there is one, so a note
 * exists exactly when the action it belongs to was saved.
 */

type Db = Pick<typeof prisma, "adminTask">;

export interface TaskInput {
  kind: "refund" | "charge" | "hfd-cancel" | "hfd-update" | "hfd-open" | "pickup" | "exchange-diff";
  /** One open note per key: the same key again updates that note */
  key?: string;
  title: string;
  detail?: string | null;
  amount?: number | null;
  orderId?: string | null;
  exchangeId?: string | null;
  href?: string | null;
}

// Isolated left-to-right (U+2066…U+2069), so "#AB12CD" keeps its order inside
// Hebrew text instead of trading places with the brackets around it
export const shortId = (id: string) => `\u2066#${id.slice(-6).toUpperCase()}\u2069`;
export const orderHref = (orderId: string) => `/admin/orders?order=${orderId}`;
export const exchangeHref = (exchangeId: string) => `/admin/exchanges?q=${exchangeId.slice(-6).toUpperCase()}`;
const money = (n: number) => `₪${Math.round(Math.abs(n) * 100) / 100}`;

/** Adds a note, or updates the open note with the same key. */
export async function openTask(db: Db, t: TaskInput) {
  const data = {
    kind: t.kind, title: t.title, detail: t.detail ?? null, amount: t.amount ?? null,
    orderId: t.orderId ?? null, exchangeId: t.exchangeId ?? null, href: t.href ?? null,
  };
  if (t.key) {
    const open = await db.adminTask.findFirst({ where: { key: t.key, doneAt: null } });
    if (open) return db.adminTask.update({ where: { id: open.id }, data });
  }
  return db.adminTask.create({ data: { ...data, key: t.key ?? null } });
}

/** Closes the open notes with these keys, as done by the site itself. */
export async function closeTasks(db: Db, keys: string[]) {
  if (keys.length === 0) return;
  await db.adminTask.updateMany({ where: { key: { in: keys }, doneAt: null }, data: { doneAt: new Date(), doneBy: "auto" } });
}

/** How the customer of this order paid, for "refund … in Hyp" and the like. */
export function paidVia(order: { manual: boolean; paymentMethod: string | null; codAmount: number | null }): string {
  if (order.codAmount != null) return "במזומן";
  if (order.manual) return order.paymentMethod ? `ב${PAYMENT_METHOD_LABEL[order.paymentMethod as keyof typeof PAYMENT_METHOD_LABEL] ?? order.paymentMethod}` : "ידנית";
  return "ב-Hyp";
}

type OrderForTask = { id: string; customerName: string; manual: boolean; paymentMethod: string | null; codAmount: number | null };

/**
 * A paid order's total moved by `delta` (positive: the customer owes more).
 * Keeps one note per order with the running difference; back to zero closes it.
 */
export async function orderMoneyDiff(db: Db, order: OrderForTask, delta: number) {
  if (Math.abs(delta) < 0.01) return;
  const key = `order-money:${order.id}`;
  const open = await db.adminTask.findFirst({ where: { key, doneAt: null } });
  const amount = Math.round(((open?.amount ?? 0) + delta) * 100) / 100;
  if (Math.abs(amount) < 0.01) { await closeTasks(db, [key]); return; }
  await openTask(db, {
    key,
    kind: amount > 0 ? "charge" : "refund",
    amount,
    title: amount > 0
      ? `לגבות ${money(amount)} מ${order.customerName}`
      : `להחזיר ${money(amount)} ל${order.customerName}`,
    detail: `הסכום של הזמנה ${shortId(order.id)} השתנה בעריכה — ${amount > 0 ? "לגבות את ההפרש" : "לזכות את ההפרש"} ${paidVia(order)}`,
    orderId: order.id,
    href: orderHref(order.id),
  });
}

/**
 * An order HFD already has was edited: update the shipment there. `changes`
 * lists what changed. shipmentNumber is null for a cash-on-delivery shipment
 * the admin opened by hand, whose number the site never learns.
 */
export async function orderHfdUpdate(db: Db, order: { id: string; customerName: string; shipmentNumber: string | null }, changes: string[]) {
  if (changes.length === 0) return;
  const key = `order-hfd-update:${order.id}`;
  const open = await db.adminTask.findFirst({ where: { key, doneAt: null } });
  // Keep what an earlier edit changed too, until the admin updates HFD
  const before = open?.detail?.match(/^מה השתנה: (.*?)\./)?.[1]?.split(", ") ?? [];
  const all = [...new Set([...before, ...changes])];
  await openTask(db, {
    key,
    kind: "hfd-update",
    title: order.shipmentNumber
      ? `לעדכן ב-HFD את משלוח ${order.shipmentNumber}`
      : `לעדכן ב-HFD את המשלוח של הזמנה ${shortId(order.id)}`,
    detail: `מה השתנה: ${all.join(", ")}. הזמנה ${shortId(order.id)} של ${order.customerName} נערכה אחרי שנשלחה ל-HFD.`,
    orderId: order.id,
    href: orderHref(order.id),
  });
}

/** A cash-on-delivery order was approved or released: the admin opens its shipment in HFD. */
export async function orderCodShipment(db: Db, order: { id: string; customerName: string; codAmount: number; address: string; city: string }) {
  await openTask(db, {
    key: `order-hfd-open:${order.id}`,
    kind: "hfd-open",
    amount: order.codAmount,
    title: `לפתוח משלוח ב-HFD ל${order.customerName} — גביית מזומן ${money(order.codAmount)}`,
    detail: `הזמנה ${shortId(order.id)} במזומן לשליח · ${order.address}, ${order.city}`,
    orderId: order.id,
    href: orderHref(order.id),
  });
}
