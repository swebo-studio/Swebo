import { prisma } from "@/lib/db";
import { moveStock } from "@/lib/orderEdit";
import { closeTasks, openTask, orderHref, paidVia, shortId } from "@/lib/adminTasks";

/**
 * "ביטול הזמנה / החזר" in the order editor: an admin cancels an order at any
 * stage — waiting for approval, just placed, packed, shipped, or delivered a
 * week ago — and types how much the customer got back.
 *
 * Everything around it is done by hand, on purpose:
 * - the refund itself (Hyp, cash, Bit…) — the site only records the amount;
 * - HFD — nothing is sent to or cancelled at HFD, whatever the order's stage;
 * - the customer — no SMS goes out.
 * What is left to do there goes on the admin's notepad (lib/adminTasks): the
 * refund, and cancelling an HFD shipment that was opened and not delivered.
 *
 * Stock: an approved order already took its units, so the admin chooses
 * whether they go back (e.g. not when the customer kept the item). An order
 * still waiting for approval took nothing, so nothing moves.
 *
 * A cancelled order leaves every order and sales figure that counts paid
 * orders; the dashboard's monthly earnings take its refund off what was
 * collected (lib/shippingRevenue). A payment confirmation that arrives later
 * never revives it (lib/fulfillOrder claimPaid).
 */

export class OrderCancelError extends Error {}

export interface OrderCancelInput {
  /** What the customer got back, as the admin typed it */
  refundAmount: number;
  /** Put the order's units back in stock (approved orders only) */
  restock: boolean;
  note: string;
}

export function parseOrderCancel(body: unknown): { ok: true; input: OrderCancelInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const raw = typeof b.refundAmount === "string" ? b.refundAmount.trim() : b.refundAmount;
  if (raw === "" || raw == null) return { ok: false, error: "יש להזין את סכום הזיכוי (אפשר 0)" };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100_000) return { ok: false, error: "סכום הזיכוי לא תקין" };
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";
  return { ok: true, input: { refundAmount: Math.round(n * 100) / 100, restock: b.restock === true, note } };
}

export async function cancelOrder(orderId: string, input: OrderCancelInput) {
  return prisma.$transaction(async (tx) => {
    // Locks the order, so a double click or two admins cancel it once
    await tx.$executeRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new OrderCancelError("ההזמנה לא נמצאה");
    if (order.status === "cancelled") throw new OrderCancelError("ההזמנה כבר בוטלה");
    const openExchanges = await tx.exchange.count({ where: { orderId, status: "open" } });
    if (openExchanges > 0) {
      throw new OrderCancelError("להזמנה יש קריאת החלפה פתוחה — יש לסגור או לבטל אותה קודם בעמוד ההחלפות");
    }

    const paid = order.status === "paid";
    const restock = paid && input.restock;
    if (restock) {
      for (const item of order.items) {
        if (!item.productId) continue; // product deleted: nowhere to put it back
        await moveStock(tx, { productId: item.productId, color: item.color, size: item.size }, item.quantity, item.productName);
      }
    }

    // The notepad: what the admin still has to do outside the site
    const label = `הזמנה ${shortId(order.id)}`;
    if (input.refundAmount > 0) {
      await openTask(tx, {
        key: `order-refund:${order.id}`,
        kind: "refund",
        amount: -input.refundAmount,
        title: `להחזיר ₪${input.refundAmount} ל${order.customerName}`,
        detail: `${label} בוטלה — לבצע את הזיכוי ${paidVia(order)}${input.note ? ` · ${input.note}` : ""}`,
        orderId: order.id,
        href: orderHref(order.id),
      });
    }
    // A shipment HFD already delivered has nothing left to cancel
    if (order.shipmentNumber && order.orderStage !== "done") {
      await openTask(tx, {
        key: `order-hfd-cancel:${order.id}`,
        kind: "hfd-cancel",
        title: `לבטל ב-HFD את משלוח ${order.shipmentNumber}`,
        detail: `${label} של ${order.customerName} בוטלה אחרי שנשלחה ל-HFD`,
        orderId: order.id,
        href: orderHref(order.id),
      });
    }
    // Opening or updating a shipment for a cancelled order is no longer needed
    await closeTasks(tx, [`order-hfd-open:${order.id}`, `order-hfd-update:${order.id}`]);

    return tx.order.update({
      where: { id: orderId },
      data: {
        status: "cancelled",
        cancelledAt: new Date(),
        refundAmount: input.refundAmount,
        cancelNote: input.note || null,
        cancelRestocked: restock,
        cancelledUnpaid: !paid,
      },
      include: {
        items: { include: { product: true } },
        exchanges: { select: { id: true, status: true }, orderBy: { createdAt: "asc" } },
      },
    });
  });
}
