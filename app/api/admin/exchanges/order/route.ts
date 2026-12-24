import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { orderItemName, orderItemImage } from "@/lib/orderItem";

/**
 * Finds the approved orders an exchange can be opened against, by order
 * number (its last 6 characters, as customers and SMS show it), by phone, or
 * by its full id. Each line says how many units are still free to return.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 4) return Response.json([]);
  const digits = q.replace(/\D/g, "");
  const isPhone = /^[\d\s()+.-]+$/.test(q) && digits.length >= 7;

  const orders = await prisma.order.findMany({
    where: {
      status: "paid",
      OR: [
        { id: q },
        { id: { endsWith: q.toLowerCase() } },
        ...(isPhone ? [{ customerPhone: { contains: digits.slice(-9) } }] : []),
      ],
    },
    include: {
      items: { include: { product: { select: { nameHe: true, image: true } } } },
      exchanges: { where: { status: { not: "cancelled" } }, include: { items: { where: { direction: "return" } } } },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return Response.json(orders.map((o) => {
    const used = new Map<string, number>();
    for (const ex of o.exchanges) for (const it of ex.items) {
      if (it.orderItemId) used.set(it.orderItemId, (used.get(it.orderItemId) ?? 0) + it.quantity);
    }
    return {
      id: o.id,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      createdAt: o.createdAt,
      total: o.total,
      items: o.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        name: orderItemName(i),
        image: orderItemImage(i),
        color: i.color,
        size: i.size,
        quantity: i.quantity,
        free: Math.max(0, i.quantity - (used.get(i.id) ?? 0)),
      })),
    };
  }));
}
