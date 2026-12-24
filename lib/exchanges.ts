import { prisma } from "@/lib/db";
import { moveStock, OrderEditError, type Tx } from "@/lib/orderEdit";
import { getSmsTemplate, renderSmsTemplate, sendSMS } from "@/lib/notify";
import { cancelHFDShipment, createHFDShipment } from "@/lib/hfd";
import { orderItemName, orderItemImage, snapshotImage } from "@/lib/orderItem";
import type { SMS_TEMPLATES } from "@/lib/smsTemplates";
import { closeTasks, exchangeHref, openTask, shortId } from "@/lib/adminTasks";

/**
 * Exchange requests ("קריאות החלפה"). An admin opens one against a customer's
 * original order: the items the customer sends back, and the replacements the
 * studio sends out. It is kept apart from orders — it never counts in orders,
 * sales or analytics.
 *
 * Stock:
 *  - the replacements leave stock the moment the exchange is opened;
 *  - the returned items go back only when an admin marks them received in
 *    the studio and in good condition ("damaged" keeps them out);
 *  - cancelling puts the replacements back, but only if they were not shipped.
 *
 * Every step texts the customer, from templates editable at /admin/sms.
 *
 * The admin's notepad (lib/adminTasks) gets what is done outside the site:
 * arranging the returned item's pickup (closed once it is received), a price
 * difference between what comes back and what is sent, and an HFD shipment
 * left to cancel by hand.
 */

export class ExchangeError extends Error {}

/** The replacement's way to the customer, in order */
export const EXCHANGE_STAGES = ["opened", "packed", "shipped", "delivered"] as const;
export type ExchangeStage = typeof EXCHANGE_STAGES[number];
/** Before these, the replacement is still in the studio */
const NOT_SENT: ExchangeStage[] = ["opened", "packed"];

const MAX_QTY = 100;

export interface NewExchangeInput {
  orderId: string;
  returns: { orderItemId: string; quantity: number }[];
  sends: { productId: string; color: string | null; size: string; quantity: number }[];
  note: string;
}

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const qty = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_QTY ? n : null;
};

export function parseNewExchange(body: unknown): { ok: true; input: NewExchangeInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "בקשה לא תקינה" };
  const b = body as Record<string, unknown>;
  const orderId = text(b.orderId, 60);
  if (!orderId) return { ok: false, error: "חסרה ההזמנה המקורית" };
  if (!Array.isArray(b.returns) || !Array.isArray(b.sends)) return { ok: false, error: "בקשה לא תקינה" };

  const returns: NewExchangeInput["returns"] = [];
  for (const r of b.returns as Record<string, unknown>[]) {
    const orderItemId = text(r?.orderItemId, 60);
    const quantity = qty(r?.quantity);
    if (!orderItemId || !quantity) return { ok: false, error: "פריט מוחזר לא תקין" };
    returns.push({ orderItemId, quantity });
  }
  const sends: NewExchangeInput["sends"] = [];
  for (const s of b.sends as Record<string, unknown>[]) {
    const productId = text(s?.productId, 60);
    const quantity = qty(s?.quantity);
    const size = text(s?.size, 40);
    if (!productId || !quantity) return { ok: false, error: "פריט חדש לא תקין" };
    sends.push({ productId, color: text(s?.color, 80) || null, size, quantity });
  }
  if (returns.length === 0) return { ok: false, error: "בחרו לפחות פריט אחד שהלקוח מחזיר" };
  if (sends.length === 0) return { ok: false, error: "בחרו לפחות פריט חדש אחד לשליחה" };
  return { ok: true, input: { orderId, returns, sends, note: text(b.note, 1000) } };
}

/** How many of each order line are already in an exchange that was not cancelled */
async function alreadyReturned(tx: Tx, orderId: string): Promise<Map<string, number>> {
  const rows = await tx.exchangeItem.findMany({
    where: { direction: "return", exchange: { orderId, status: { not: "cancelled" } } },
    select: { orderItemId: true, quantity: true },
  });
  const map = new Map<string, number>();
  for (const r of rows) if (r.orderItemId) map.set(r.orderItemId, (map.get(r.orderItemId) ?? 0) + r.quantity);
  return map;
}

/** Runs moveStock, turning its errors into ExchangeError */
async function stock(tx: Tx, key: { productId: string; color: string | null; size: string }, delta: number, label: string) {
  try {
    await moveStock(tx, key, delta, label);
  } catch (e) {
    if (e instanceof OrderEditError) throw new ExchangeError(e.message);
    throw e;
  }
}

export async function createExchange(input: NewExchangeInput) {
  const exchange = await prisma.$transaction(async (tx) => {
    // Two admins opening exchanges for the same order queue up here, so the
    // "already returned" count below cannot be read twice before either saves
    await tx.$executeRaw`SELECT id FROM "Order" WHERE id = ${input.orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: input.orderId }, include: { items: { include: { product: true } } } });
    if (!order) throw new ExchangeError("ההזמנה המקורית לא נמצאה");
    if (order.status !== "paid") throw new ExchangeError("אפשר לפתוח קריאת החלפה רק להזמנה מאושרת");

    const used = await alreadyReturned(tx, order.id);
    const wanted = new Map<string, number>();
    for (const r of input.returns) wanted.set(r.orderItemId, (wanted.get(r.orderItemId) ?? 0) + r.quantity);
    const returnRows = [];
    // What the customer paid for what comes back, against today's price of
    // what is sent — a difference goes on the notepad to settle by hand
    let returnValue = 0;
    let sendValue = 0;
    for (const [orderItemId, quantity] of wanted) {
      const line = order.items.find((i) => i.id === orderItemId);
      if (!line) throw new ExchangeError("פריט מוחזר לא שייך להזמנה");
      const left = line.quantity - (used.get(orderItemId) ?? 0);
      if (quantity > left) {
        throw new ExchangeError(left <= 0
          ? `${orderItemName(line)} כבר נמצא בקריאת החלפה אחרת`
          : `מ${orderItemName(line)} אפשר להחזיר עד ${left}`);
      }
      returnValue += line.price * quantity;
      returnRows.push({
        direction: "return",
        orderItemId,
        productId: line.productId,
        productName: orderItemName(line),
        productImage: orderItemImage(line),
        color: line.color,
        size: line.size,
        quantity,
      });
    }

    const sendRows = [];
    for (const s of input.sends) {
      const product = await tx.product.findUnique({
        where: { id: s.productId },
        include: { colors: { include: { images: true, sizes: true } } },
      });
      if (!product) throw new ExchangeError("מוצר להחלפה לא נמצא");
      const color = product.colors.length > 0 ? product.colors.find((c) => c.nameHe === s.color) : null;
      if (product.colors.length > 0 && !color) throw new ExchangeError(`בחרו צבע ל${product.nameHe}`);
      if (color && color.sizes.length > 0 && !color.sizes.some((z) => z.size === s.size)) {
        throw new ExchangeError(`בחרו מידה ל${product.nameHe}`);
      }
      // Taken now: the replacement is reserved the moment the exchange opens
      await stock(tx, { productId: product.id, color: color?.nameHe ?? null, size: s.size }, -s.quantity, product.nameHe);
      sendValue += product.price * s.quantity;
      sendRows.push({
        direction: "send",
        productId: product.id,
        productName: product.nameHe,
        productImage: snapshotImage(product, color?.nameHe),
        color: color?.nameHe ?? null,
        size: s.size,
        quantity: s.quantity,
      });
    }

    const created = await tx.exchange.create({
      data: {
        orderId: order.id,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        address: order.address,
        floor: order.floor,
        apartment: order.apartment,
        city: order.city,
        note: input.note,
        items: { create: [...returnRows, ...sendRows] },
      },
      include: { items: true },
    });

    const label = `החלפה ${shortId(created.id)} (הזמנה ${shortId(order.id)})`;
    await openTask(tx, {
      key: `exchange-pickup:${created.id}`,
      kind: "pickup",
      title: `לתאם איסוף של המוצר המוחזר מ${order.customerName}`,
      detail: `${label} · ${returnRows.map((r) => `${r.productName}${r.size ? ` מידה ${r.size}` : ""} ×${r.quantity}`).join(", ")} · ${order.address}, ${order.city}`,
      exchangeId: created.id,
      orderId: order.id,
      href: exchangeHref(created.id),
    });
    const diff = Math.round((sendValue - returnValue) * 100) / 100;
    if (Math.abs(diff) >= 0.01) {
      await openTask(tx, {
        key: `exchange-diff:${created.id}`,
        kind: "exchange-diff",
        amount: diff,
        title: diff > 0
          ? `לגבות ₪${diff} מ${order.customerName} — הפרש מחיר בהחלפה`
          : `להחזיר ₪${-diff} ל${order.customerName} — הפרש מחיר בהחלפה`,
        detail: `${label} · שולם על המוחזר ₪${Math.round(returnValue * 100) / 100}, מחיר המוצר החדש ₪${Math.round(sendValue * 100) / 100}`,
        exchangeId: created.id,
        orderId: order.id,
        href: exchangeHref(created.id),
      });
    }
    return created;
  });
  return exchange;
}

type ExchangeWithItems = NonNullable<Awaited<ReturnType<typeof loadExchange>>>;

function loadExchange(id: string) {
  return prisma.exchange.findUnique({ where: { id }, include: { items: true } });
}

const itemsText = (items: ExchangeWithItems["items"], direction: string) =>
  items
    .filter((i) => i.direction === direction)
    .map((i) => `${i.productName} (${[i.color, i.size].filter(Boolean).join(" / ")}) x${i.quantity}`)
    .join(", ");

/** Texts the customer one step of the exchange. A blanked template sends nothing. */
export async function notifyExchange(exchange: ExchangeWithItems, key: keyof typeof SMS_TEMPLATES) {
  if (!exchange.customerPhone) return;
  const template = (await getSmsTemplate(key)).trim();
  if (!template) return;
  await sendSMS(exchange.customerPhone, renderSmsTemplate(template, {
    name: exchange.customerName,
    exchangeId: exchange.id.slice(-6).toUpperCase(),
    orderId: exchange.orderId.slice(-6).toUpperCase(),
    returnItems: itemsText(exchange.items, "return"),
    newItems: itemsText(exchange.items, "send"),
    shipment: exchange.shipmentNumber ?? "",
  }));
}

/** Marks the exchange done once the replacement was delivered and the return checked */
async function closeIfComplete(tx: Tx, id: string) {
  await tx.exchange.updateMany({
    where: { id, status: "open", stage: "delivered", returnStatus: { not: "awaiting" } },
    data: { status: "done" },
  });
}

const STAGE_SMS: Partial<Record<ExchangeStage, keyof typeof SMS_TEMPLATES>> = {
  packed: "sms.exchangePacked",
  shipped: "sms.exchangeShipped",
  delivered: "sms.exchangeDelivered",
};
const STAGE_FROM: Record<ExchangeStage, ExchangeStage[]> = {
  opened: [],
  packed: ["opened"],
  shipped: ["opened", "packed"],
  delivered: ["shipped"],
};

export type ExchangeAction =
  | { action: "stage"; stage: ExchangeStage; shipmentNumber?: string }
  | { action: "return"; ok: boolean }
  | { action: "cancel" }
  | { action: "details"; note?: string; shipmentNumber?: string; customerName?: string; customerPhone?: string; address?: string; floor?: string; apartment?: string; city?: string };

export function parseExchangeAction(body: unknown): ExchangeAction | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.action === "stage" && EXCHANGE_STAGES.includes(b.stage as ExchangeStage) && b.stage !== "opened") {
    return { action: "stage", stage: b.stage as ExchangeStage, shipmentNumber: b.shipmentNumber === undefined ? undefined : text(b.shipmentNumber, 40) };
  }
  if (b.action === "return" && typeof b.ok === "boolean") return { action: "return", ok: b.ok };
  if (b.action === "cancel") return { action: "cancel" };
  if (b.action === "details") {
    const out: Extract<ExchangeAction, { action: "details" }> = { action: "details" };
    if (b.note !== undefined) out.note = text(b.note, 1000);
    if (b.shipmentNumber !== undefined) out.shipmentNumber = text(b.shipmentNumber, 40);
    for (const k of ["customerName", "customerPhone", "address", "floor", "apartment", "city"] as const) {
      if (b[k] !== undefined) out[k] = text(b[k], 120);
    }
    return out;
  }
  return null;
}

/**
 * Applies one admin action. Each step claims its own transition in the
 * UPDATE's WHERE, so a double click never moves stock or texts twice. Returns
 * the exchange as it now is, and a warning to show the admin, if any.
 */
export async function applyExchangeAction(id: string, act: ExchangeAction): Promise<{ exchange: ExchangeWithItems; warning?: string }> {
  const current = await loadExchange(id);
  if (!current) throw new ExchangeError("קריאת ההחלפה לא נמצאה");
  let warning: string | undefined;

  if (act.action === "details") {
    if (current.status !== "open") throw new ExchangeError("קריאת ההחלפה סגורה");
    const { action: _a, ...data } = act;
    if (data.customerName === "" || data.customerPhone === "" || data.address === "" || data.city === "") {
      throw new ExchangeError("שם, טלפון, כתובת ועיר הם שדות חובה");
    }
    await prisma.exchange.update({ where: { id }, data: { ...data, ...(data.shipmentNumber === "" ? { shipmentNumber: null } : {}) } });
    return { exchange: (await loadExchange(id))! };
  }

  if (act.action === "stage") {
    const moved = await prisma.$transaction(async (tx) => {
      const res = await tx.exchange.updateMany({
        where: { id, status: "open", stage: { in: STAGE_FROM[act.stage] } },
        data: { stage: act.stage, ...(act.shipmentNumber ? { shipmentNumber: act.shipmentNumber } : {}) },
      });
      if (res.count === 0) return false;
      await closeIfComplete(tx, id);
      return true;
    });
    if (!moved) throw new ExchangeError("השלב כבר עודכן — רעננו את הדף");
    const exchange = (await loadExchange(id))!;
    const key = STAGE_SMS[act.stage];
    if (key) await notifyExchange(exchange, key).catch((e) => console.error("[Exchange] SMS failed:", id, e));
    return { exchange };
  }

  if (act.action === "return") {
    const done = await prisma.$transaction(async (tx) => {
      const res = await tx.exchange.updateMany({
        where: { id, status: "open", returnStatus: "awaiting" },
        data: { returnStatus: act.ok ? "ok" : "damaged", returnCheckedAt: new Date() },
      });
      if (res.count === 0) return false;
      // It arrived, so its pickup was arranged
      await closeTasks(tx, [`exchange-pickup:${id}`]);
      if (act.ok) {
        // Only now, received and checked in the studio, does it go back to stock
        for (const item of current.items) {
          if (item.direction !== "return" || !item.productId) continue;
          await stock(tx, { productId: item.productId, color: item.color, size: item.size }, item.quantity, item.productName);
        }
      }
      await closeIfComplete(tx, id);
      return true;
    });
    if (!done) throw new ExchangeError("המוצר המוחזר כבר סומן — רעננו את הדף");
    const exchange = (await loadExchange(id))!;
    if (act.ok) await notifyExchange(exchange, "sms.exchangeReturnReceived").catch((e) => console.error("[Exchange] SMS failed:", id, e));
    return { exchange };
  }

  // cancel
  if (current.status !== "open") throw new ExchangeError("קריאת ההחלפה כבר סגורה");
  const restock = NOT_SENT.includes(current.stage as ExchangeStage);
  const cancelled = await prisma.$transaction(async (tx) => {
    const res = await tx.exchange.updateMany({
      where: { id, status: "open", stage: current.stage },
      data: { status: "cancelled", cancelledAt: new Date(), restockedOnCancel: restock },
    });
    if (res.count === 0) return false;
    if (restock) {
      // Not sent yet: the reserved replacement goes back on the shelf
      for (const item of current.items) {
        if (item.direction !== "send" || !item.productId) continue;
        await stock(tx, { productId: item.productId, color: item.color, size: item.size }, item.quantity, item.productName);
      }
    }
    // Nothing comes back and nothing is settled for an exchange that is off
    await closeTasks(tx, [`exchange-pickup:${id}`, `exchange-diff:${id}`]);
    return true;
  });
  if (!cancelled) throw new ExchangeError("קריאת ההחלפה כבר עודכנה — רעננו את הדף");

  // An HFD shipment opened for a replacement that never left is called off too
  if (restock && current.shipmentRandId) {
    const res = await cancelHFDShipment(current.shipmentRandId).catch(() => null);
    if (!res || res.status !== "OK") warning = "ביטול המשלוח ב-HFD לא הצליח — יש לבטל אותו ידנית (נוסף לפנקס)";
  }
  // A shipment HFD would not cancel, or one the admin opened there by hand
  if (restock && current.shipmentNumber && (warning || !current.shipmentRandId)) {
    await openTask(prisma, {
      key: `exchange-hfd-cancel:${id}`,
      kind: "hfd-cancel",
      title: `לבטל ב-HFD את משלוח ${current.shipmentNumber}`,
      detail: `החלפה ${shortId(id)} של ${current.customerName} בוטלה לפני שהמוצר נשלח`,
      exchangeId: id,
      orderId: current.orderId,
      href: exchangeHref(id),
    }).catch((e) => console.error("[Exchange] notepad note failed:", id, e));
  }
  const exchange = (await loadExchange(id))!;
  await notifyExchange(exchange, "sms.exchangeCancelled").catch((e) => console.error("[Exchange] SMS failed:", id, e));
  return { exchange, warning };
}

/**
 * Opens an HFD home delivery for the replacement, to the exchange's address.
 * Never automatic — only from the admin's button. The claim on hfdSentAt
 * keeps a double click from opening two shipments; HFD refusing clears it.
 */
export async function shipExchangeWithHfd(id: string): Promise<ExchangeWithItems> {
  const claimed = await prisma.exchange.updateMany({
    where: { id, status: "open", shipmentNumber: null, hfdSentAt: null },
    data: { hfdSentAt: new Date() },
  });
  if (claimed.count === 0) throw new ExchangeError("כבר נפתח משלוח לקריאה הזו");
  const exchange = (await loadExchange(id))!;
  const products = await prisma.product.findMany({
    where: { id: { in: exchange.items.filter((i) => i.direction === "send" && i.productId).map((i) => i.productId!) } },
    select: { id: true, price: true },
  });
  const value = exchange.items
    .filter((i) => i.direction === "send")
    .reduce((s, i) => s + (products.find((p) => p.id === i.productId)?.price ?? 0) * i.quantity, 0);

  const result = await createHFDShipment({
    id: exchange.id,
    customerName: exchange.customerName,
    customerPhone: exchange.customerPhone,
    customerEmail: exchange.customerEmail,
    address: exchange.address,
    floor: exchange.floor,
    apartment: exchange.apartment,
    city: exchange.city,
    total: value,
    isEpost: false,
    remarks: `החלפה #${exchange.id.slice(-6).toUpperCase()} (הזמנה #${exchange.orderId.slice(-6).toUpperCase()})`,
  });
  if (!result?.shipmentNumber) {
    await prisma.exchange.update({ where: { id }, data: { hfdSentAt: null } });
    if (!result && !process.env.HFD_CLIENT_NUMBER) throw new ExchangeError("HFD לא מוגדר באתר");
    throw new ExchangeError(result?.errorMessage ? `HFD: ${result.errorMessage}` : "פתיחת המשלוח ב-HFD נכשלה — נסו שוב");
  }
  await prisma.exchange.update({
    where: { id },
    data: { shipmentNumber: String(result.shipmentNumber), shipmentRandId: result.randNumber ? String(result.randNumber) : null },
  });
  return (await loadExchange(id))!;
}
