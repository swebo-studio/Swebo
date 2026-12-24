import { prisma } from "@/lib/db";
import { snapshotImage } from "@/lib/orderItem";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/paymentMethods";
import { orderCodShipment, orderHfdUpdate, orderMoneyDiff } from "@/lib/adminTasks";

/**
 * An admin's edit of a placed order, and an order an admin creates by hand
 * (createManualOrder, at the end).
 *
 * The edit covers customer details, delivery, and the lines themselves (swap a product, colour or size, change quantities and prices,
 * add or remove lines). Everything is saved on the same order in one
 * transaction, so it either all lands or nothing does.
 *
 * Stock: a paid order already took its stock (see fulfillPaidOrder), so the
 * edit moves stock by the difference — a removed or reduced line puts its
 * units back, an added or increased one takes them, and the edit is refused
 * when the stock is not there. Unpaid orders take nothing until payment, and
 * cancelled or failed ones never take it again, so their edits leave stock
 * alone.
 *
 * Money: lines keep a unit price each (editable). The order's discount — the
 * coupon's share, which is not on any line — stays as a separate amount, so
 * subtotal = lines − discount and total = subtotal + delivery, the same sums
 * checkout makes. Editing never charges or refunds the customer: that stays in
 * Hyp, and a paid order's changed total goes on the admin's notepad as a
 * difference to charge or refund (lib/adminTasks), as does a change to an
 * order HFD already has.
 *
 * Cash on delivery: the admin can make a home-delivery order cash on delivery
 * and type what the courier collects (codAmount). It is approved like a paid
 * order but texts that amount and skips HFD (lib/fulfillOrder). Once an order
 * is approved its way of paying stays put: a card order cannot turn into cash
 * after the fact, nor an approved cash order into one that looks paid by card.
 *
 * In-store purchase ("store"): a sale made in the SWEBO studio. Like cash on
 * delivery it exists only here, never at checkout. Its approval skips HFD,
 * moves the order straight to "done" and texts the customer a receipt
 * (lib/fulfillOrder). It too is fixed once the order is approved.
 */

const MAX_LINES = 50;
const MAX_TEXT = 120;

export interface EditLineInput {
  /** An existing line of this order; absent for a new one */
  id?: string;
  /** null only on an existing line whose product was deleted */
  productId: string | null;
  color: string | null;
  size: string;
  quantity: number;
  price: number;
}

export interface OrderEditInput {
  customer: { name: string; email: string; phone: string; address: string; city: string; floor: string | null; apartment: string | null };
  deliveryMode: "home" | "epost" | "self" | "store";
  pudoCodeDestination: string | null;
  pudoPointName: string | null;
  delivery: number;
  discount: number;
  /** Cash for the courier; null when the order is not cash on delivery */
  codAmount: number | null;
  /** Manual orders only (undefined when not sent): how it was paid */
  paymentMethod?: PaymentMethod | null;
  /** Manual orders only: open the HFD shipment on approval */
  autoHfd?: boolean;
  items: EditLineInput[];
}

export class OrderEditError extends Error {}

const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100_000 ? Math.round(v * 100) / 100 : null);

/** The request body, checked. Returns an error message for the admin when it is not usable. */
export function parseOrderEdit(body: unknown): { ok: true; input: OrderEditInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const c = (b.customer ?? {}) as Record<string, unknown>;
  const customer = {
    name: text(c.name, 60),
    email: text(c.email),
    phone: text(c.phone, 20),
    address: text(c.address, 200),
    city: text(c.city),
    floor: text(c.floor, 20) || null,
    apartment: text(c.apartment, 20) || null,
  };
  if (!customer.name) return { ok: false, error: "חסר שם לקוח" };
  if (!/^[\d\s()+-]{9,20}$/.test(customer.phone)) return { ok: false, error: "מספר טלפון לא תקין" };
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return { ok: false, error: "כתובת אימייל לא תקינה" };

  const deliveryMode = (["home", "epost", "self", "store"] as const).find((m) => m === b.deliveryMode);
  if (!deliveryMode) return { ok: false, error: "שיטת משלוח לא תקינה" };
  if (deliveryMode === "home" && (!customer.address || !customer.city)) return { ok: false, error: "למשלוח עד הבית צריך כתובת ועיר" };
  const pudoCodeDestination = text(b.pudoCodeDestination, 40) || null;
  const pudoPointName = text(b.pudoPointName) || null;
  if (deliveryMode === "epost" && !pudoCodeDestination) return { ok: false, error: "לנקודת איסוף צריך קוד נקודה" };

  const delivery = money(b.delivery);
  const discount = money(b.discount ?? 0);
  if (delivery === null) return { ok: false, error: "דמי משלוח לא תקינים" };
  if (discount === null) return { ok: false, error: "הנחה לא תקינה" };
  let codAmount: number | null = null;
  if (b.codAmount != null) {
    codAmount = money(b.codAmount);
    if (codAmount === null) return { ok: false, error: "סכום לתשלום לשליח לא תקין" };
    if (deliveryMode !== "home") return { ok: false, error: "תשלום במזומן לשליח אפשרי רק במשלוח עד הבית" };
  }

  const rawItems = Array.isArray(b.items) ? b.items : [];
  if (rawItems.length === 0) return { ok: false, error: "בהזמנה חייב להיות לפחות פריט אחד" };
  if (rawItems.length > MAX_LINES) return { ok: false, error: "יותר מדי פריטים" };
  const items: EditLineInput[] = [];
  for (const raw of rawItems as Record<string, unknown>[]) {
    const quantity = raw.quantity;
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 100) return { ok: false, error: "כמות לא תקינה" };
    const price = money(raw.price);
    if (price === null) return { ok: false, error: "מחיר לא תקין" };
    const id = typeof raw.id === "string" && raw.id ? raw.id : undefined;
    const productId = typeof raw.productId === "string" && raw.productId ? raw.productId : null;
    if (!productId && !id) return { ok: false, error: "יש לבחור מוצר לכל פריט חדש" };
    items.push({
      id,
      productId,
      color: text(raw.color) || null,
      size: text(raw.size, 40),
      quantity: quantity as number,
      price,
    });
  }
  let paymentMethod: PaymentMethod | null | undefined;
  if (b.paymentMethod !== undefined) {
    paymentMethod = PAYMENT_METHODS.find((m) => m === b.paymentMethod) ?? null;
    if (b.paymentMethod !== null && !paymentMethod) return { ok: false, error: "אמצעי תשלום לא תקין" };
  }
  const autoHfd = b.autoHfd === undefined ? undefined : b.autoHfd === true;
  return { ok: true, input: { customer, deliveryMode, pudoCodeDestination, pudoPointName, delivery, discount, codAmount, paymentMethod, autoHfd, items } };
}

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
export type StockKey = { productId: string; color: string | null; size: string };

/**
 * Moves stock for one product/colour/size by `delta` (positive returns units,
 * negative takes them), with the same row choice fulfillPaidOrder makes. A
 * take only succeeds when the stock is there, checked in the UPDATE itself.
 */
export async function moveStock(tx: Tx, key: StockKey, delta: number, label: string) {
  if (delta === 0) return;
  const take = delta < 0;
  const n = Math.abs(delta);
  const colorRow = key.color
    ? await tx.productColor.findFirst({ where: { productId: key.productId, nameHe: key.color }, include: { sizes: true } })
    : null;

  if (colorRow) {
    if (colorRow.sizes.length > 0) {
      const sizeRow = colorRow.sizes.find((s) => s.size === key.size);
      if (!sizeRow) {
        // A size since removed from the product: nothing to put back into
        if (take) throw new OrderEditError(`המידה ${key.size} לא קיימת ב${label}`);
        return;
      }
      const res = await tx.productColorSize.updateMany({
        where: { id: sizeRow.id, ...(take ? { stock: { gte: n } } : {}) },
        data: { stock: take ? { decrement: n } : { increment: n } },
      });
      if (res.count === 0) throw new OrderEditError(`אין מספיק מלאי ל${label} (${key.color} / מידה ${key.size}) — נותרו ${sizeRow.stock}`);
      // The colour total mirrors its sizes (informational)
      await tx.productColor.update({ where: { id: colorRow.id }, data: { stock: take ? { decrement: n } : { increment: n } } });
      return;
    }
    const res = await tx.productColor.updateMany({
      where: { id: colorRow.id, ...(take ? { stock: { gte: n } } : {}) },
      data: { stock: take ? { decrement: n } : { increment: n } },
    });
    if (res.count === 0) throw new OrderEditError(`אין מספיק מלאי ל${label} (${key.color}) — נותרו ${colorRow.stock}`);
    return;
  }

  const res = await tx.product.updateMany({
    where: { id: key.productId, ...(take ? { stock: { gte: n } } : {}) },
    data: { stock: take ? { decrement: n } : { increment: n } },
  });
  if (res.count === 0) {
    if (!take) return; // product gone
    const p = await tx.product.findUnique({ where: { id: key.productId }, select: { stock: true } });
    throw new OrderEditError(`אין מספיק מלאי ל${label} — נותרו ${p?.stock ?? 0}`);
  }
}

const stockKey = (k: StockKey) => `${k.productId}\u0000${k.color ?? ""}\u0000${k.size}`;

export async function applyOrderEdit(orderId: string, input: OrderEditInput) {
  return prisma.$transaction(async (tx) => {
    // Locks the order row, so two admins saving at once queue up instead of
    // both moving stock off the same starting lines
    await tx.$executeRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new OrderEditError("ההזמנה לא נמצאה");
    if (order.status === "paid" && (order.codAmount != null) !== (input.codAmount != null)) {
      throw new OrderEditError(order.codAmount != null
        ? "ההזמנה כבר אושרה במזומן לשליח — אי אפשר לבטל את התשלום במזומן"
        : "ההזמנה כבר שולמה — אי אפשר להעביר אותה לתשלום במזומן לשליח");
    }
    if (order.status === "paid" && (order.deliveryMode === "store") !== (input.deliveryMode === "store")) {
      throw new OrderEditError(order.deliveryMode === "store"
        ? "ההזמנה כבר אושרה כקנייה בחנות — אי אפשר לשנות את שיטת המשלוח"
        : "ההזמנה כבר אושרה — אי אפשר להעביר אותה לקנייה בחנות");
    }
    const existing = new Map(order.items.map((i) => [i.id, i]));
    const lines = await buildLines(tx, input.items, existing);

    // Stock moves by the difference, only for an order that took its stock
    if (order.status === "paid") {
      const delta = new Map<string, { key: StockKey; n: number; label: string }>();
      const add = (k: StockKey, n: number, label: string) => {
        const id = stockKey(k);
        const cur = delta.get(id) ?? { key: k, n: 0, label };
        cur.n += n;
        delta.set(id, cur);
      };
      for (const old of order.items) {
        if (old.productId) add({ productId: old.productId, color: old.color, size: old.size }, old.quantity, old.productName);
      }
      for (const l of lines) {
        if (l.productId) add({ productId: l.productId, color: l.color, size: l.size }, -l.quantity, l.productName);
      }
      const moves = [...delta.values()].filter((d) => d.n !== 0);
      // Returns first, so swapping a size for another of the same row nets out
      for (const d of moves.filter((m) => m.n > 0)) await moveStock(tx, d.key, d.n, d.label);
      for (const d of moves.filter((m) => m.n < 0)) await moveStock(tx, d.key, d.n, d.label);
    }

    const { subtotal, total } = sums(lines, input);
    await notepadForEdit(tx, order, input, lines, total);

    const keptIds = new Set(lines.map((l) => l.id).filter(Boolean));
    await tx.orderItem.deleteMany({ where: { orderId, id: { notIn: [...keptIds] as string[] } } });
    for (const l of lines) {
      const data = {
        productId: l.productId, productName: l.productName, productImage: l.productImage,
        color: l.color, size: l.size, quantity: l.quantity, price: l.price, preorder: l.preorder,
      };
      if (l.id) await tx.orderItem.update({ where: { id: l.id }, data });
      else await tx.orderItem.create({ data: { ...data, orderId } });
    }

    return tx.order.update({
      where: { id: orderId },
      data: {
        ...orderFields(input),
        // A manual order's own choices; a website order has none to edit
        ...(order.manual && input.paymentMethod !== undefined
          ? { paymentMethod: input.codAmount != null ? null : input.paymentMethod, autoHfd: hfdChoice(input) }
          : {}),
        subtotal,
        total,
      },
      include: { items: { include: { product: true } } },
    });
  });
}

/** What a line becomes when saved, for both an edit and a new manual order. */
async function buildLines(tx: Tx, items: EditLineInput[], existing: Map<string, OrderItemRow>) {
  const productIds = [...new Set(items.map((i) => i.productId).filter((id): id is string => !!id))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: { colors: { include: { sizes: true, images: true } } },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  return items.map((line) => {
    const before = line.id ? existing.get(line.id) : undefined;
    if (line.id && !before) throw new OrderEditError("פריט לא שייך להזמנה הזו — רעננו את הדף ונסו שוב");

    if (!line.productId) {
      // A deleted product's line: it keeps what it was, only its quantity
      // and price can change
      if (!before || before.productId) throw new OrderEditError("יש לבחור מוצר לכל פריט");
      return {
        id: before.id, productId: null, productName: before.productName, productImage: before.productImage,
        color: before.color, size: before.size, quantity: line.quantity, price: line.price, preorder: before.preorder,
      };
    }

    const product = productMap.get(line.productId);
    if (!product) throw new OrderEditError("מוצר לא נמצא");
    // A line left as it was is not re-checked against the product: its
    // colour or size may have been renamed since, and that must not block
    // fixing a phone number
    const untouched = before && before.productId === line.productId && before.color === line.color && before.size === line.size;
    let color = line.color;
    if (untouched) {
      // keep as bought
    } else if (product.colors.length > 0) {
      const colorRow = product.colors.find((c) => c.nameHe === color);
      if (!colorRow) throw new OrderEditError(`יש לבחור צבע ל${product.nameHe}`);
      if (colorRow.sizes.length > 0 && !colorRow.sizes.some((s) => s.size === line.size)) {
        throw new OrderEditError(`יש לבחור מידה ל${product.nameHe} (${colorRow.nameHe})`);
      }
    } else {
      color = null;
    }
    // Same product and colour as before: keep the copy taken at purchase
    const unchanged = before && before.productId === product.id && before.color === color;
    return {
      id: before?.id,
      productId: product.id,
      productName: unchanged && before.productName ? before.productName : product.nameHe,
      productImage: unchanged && before.productImage ? before.productImage : snapshotImage(product, color),
      color,
      size: line.size,
      quantity: line.quantity,
      price: line.price,
      preorder: unchanged ? before.preorder : product.preorder,
    };
  });
}

type OrderItemRow = Awaited<ReturnType<Tx["orderItem"]["findMany"]>>[number];
type OrderRow = Awaited<ReturnType<Tx["order"]["findMany"]>>[number];

/** subtotal = lines − discount and total = subtotal + delivery, as checkout sums them. */
function sums(lines: { price: number; quantity: number }[], input: Pick<OrderEditInput, "discount" | "delivery">) {
  const linesTotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const discount = Math.min(input.discount, linesTotal);
  const subtotal = Math.round((linesTotal - discount) * 100) / 100;
  const total = Math.round((subtotal + input.delivery) * 100) / 100;
  return { subtotal, total };
}

/** The customer and delivery columns, shared by an edit and a new order. */
/**
 * What an edit leaves the admin to do outside the site (lib/adminTasks):
 * charge or refund a paid order's new total, and bring HFD up to date.
 */
async function notepadForEdit(
  tx: Tx,
  order: OrderRow & { items: OrderItemRow[] },
  input: OrderEditInput,
  lines: { productId: string | null; color: string | null; size: string; quantity: number }[],
  total: number,
) {
  if (order.status !== "paid") return; // nothing was charged, nothing shipped
  const next = { ...order, ...orderFields(input) };

  // Cash on delivery is collected by the courier, so its amount is HFD's business, not a refund
  if (order.codAmount == null) await orderMoneyDiff(tx, { ...next, manual: order.manual, paymentMethod: order.paymentMethod }, total - order.total);

  const changes: string[] = [];
  if (next.customerName !== order.customerName || next.customerPhone !== order.customerPhone) changes.push("פרטי הלקוח");
  if (next.address !== order.address || next.city !== order.city || next.floor !== order.floor || next.apartment !== order.apartment) changes.push("כתובת");
  if (next.deliveryMode !== order.deliveryMode || next.pudoCodeDestination !== order.pudoCodeDestination) changes.push("שיטת המשלוח");
  const itemsKey = (items: typeof lines) => items.map((i) => `${i.productId}|${i.color}|${i.size}|${i.quantity}`).sort().join(",");
  if (itemsKey(lines) !== itemsKey(order.items)) changes.push("פריטים");
  if (next.codAmount !== order.codAmount) changes.push(`סכום הגבייה (עכשיו ₪${next.codAmount})`);

  if (order.shipmentNumber) {
    // A delivered order's shipment is over: an edit to it (a returned item
    // taken off) is about money and stock, not about HFD
    if (order.orderStage === "done") return;
    await orderHfdUpdate(tx, { id: order.id, customerName: next.customerName, shipmentNumber: order.shipmentNumber }, changes);
    return;
  }
  // Cash on delivery: its shipment is opened by hand, so the site only knows
  // from the notepad — still to open: that note gets the new details; already
  // ticked off: HFD has the old ones.
  if (order.codAmount != null && next.codAmount != null && changes.length > 0) {
    const key = `order-hfd-open:${order.id}`;
    const openNote = await tx.adminTask.findFirst({ where: { key, doneAt: null } });
    const doneNote = openNote ? null : await tx.adminTask.findFirst({ where: { key, doneAt: { not: null } } });
    if (openNote) await orderCodShipment(tx, { ...next, codAmount: next.codAmount });
    else if (doneNote) await orderHfdUpdate(tx, { id: order.id, customerName: next.customerName, shipmentNumber: null }, changes);
  }
}

function orderFields(input: OrderEditInput) {
  const self = input.deliveryMode === "self";
  const store = input.deliveryMode === "store";
  return {
    customerName: input.customer.name,
    customerEmail: input.customer.email,
    customerPhone: input.customer.phone,
    address: self ? input.customer.address || "איסוף עצמי"
      : store ? input.customer.address || "קנייה בחנות"
      : input.customer.address,
    city: input.customer.city,
    floor: input.customer.floor,
    apartment: input.customer.apartment,
    deliveryMode: input.deliveryMode,
    pudoCodeDestination: input.deliveryMode === "epost" ? input.pudoCodeDestination : null,
    pudoPointName: input.deliveryMode === "epost" ? input.pudoPointName : null,
    delivery: input.delivery,
    codAmount: input.codAmount,
  };
}

/** HFD only delivers home and pickup-point orders, and cash on delivery is opened by hand. */
function hfdChoice(input: OrderEditInput): boolean {
  const ships = input.deliveryMode === "home" || input.deliveryMode === "epost";
  return ships && input.codAmount == null && input.autoHfd === true;
}

// ── Manual orders ────────────────────────────────────────────────────────

/** "pending" waits for approval in the pending list; the rest are approved at once, in that stage. */
export const MANUAL_STATUSES = ["pending", "preorder", "received", "packed", "shipped", "done"] as const;
export type ManualStatus = typeof MANUAL_STATUSES[number];

export interface ManualOrderInput extends OrderEditInput {
  status: ManualStatus;
}

/** A new manual order's request body: an edit's fields, all lines new, plus the status. */
export function parseManualOrder(body: unknown): { ok: true; input: ManualOrderInput } | { ok: false; error: string } {
  const parsed = parseOrderEdit(body);
  if (!parsed.ok) return parsed;
  const b = (body ?? {}) as Record<string, unknown>;
  if (parsed.input.items.some((i) => i.id || !i.productId)) return { ok: false, error: "יש לבחור מוצר לכל פריט" };
  const status = MANUAL_STATUSES.find((s) => s === b.status);
  if (!status) return { ok: false, error: "סטטוס הזמנה לא תקין" };
  if (parsed.input.codAmount == null && !parsed.input.paymentMethod) return { ok: false, error: "יש לבחור אמצעי תשלום" };
  return { ok: true, input: { ...parsed.input, status } };
}

/**
 * Creates an order an admin entered by hand. It lands in the same table as a
 * website order, so the orders list, the dashboard and the analytics count it
 * like any other. A pending one waits in the pending list for approval; any
 * other status is approved here, and the caller then runs fulfillPaidOrder
 * for the stock, the customer's SMS and (when chosen) the HFD shipment.
 * An in-store purchase is complete on approval, so it is always "done".
 */
export async function createManualOrder(input: ManualOrderInput) {
  return prisma.$transaction(async (tx) => {
    const lines = await buildLines(tx, input.items, new Map());
    const { subtotal, total } = sums(lines, input);
    const approved = input.status !== "pending";
    const stage = !approved
      ? (lines.some((l) => l.preorder) ? "preorder" : "received")
      : input.deliveryMode === "store" ? "done" : input.status;
    return tx.order.create({
      data: {
        ...orderFields(input),
        subtotal,
        total,
        status: approved ? "paid" : "pending",
        orderStage: stage,
        manual: true,
        paymentMethod: input.codAmount != null ? null : input.paymentMethod,
        autoHfd: hfdChoice(input),
        items: {
          create: lines.map((l) => ({
            productId: l.productId, productName: l.productName, productImage: l.productImage,
            color: l.color, size: l.size, quantity: l.quantity, price: l.price, preorder: l.preorder,
          })),
        },
      },
      include: { items: { include: { product: true } } },
    });
  });
}
