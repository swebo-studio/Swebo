import { NextRequest, after } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createExchange, ExchangeError, notifyExchange, parseNewExchange } from "@/lib/exchanges";

/**
 * Exchange requests, for the admin's "החלפות" page. Full admins only: auth()
 * is null for an analytics-only login. Under /api/admin so it keeps working
 * while the site lock is on.
 */
export async function GET() {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const exchanges = await prisma.exchange.findMany({
    include: { items: true, order: { select: { id: true, createdAt: true, total: true } } },
    orderBy: { createdAt: "desc" },
  });
  return Response.json(exchanges);
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = parseNewExchange(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    const exchange = await createExchange(parsed.input);
    after(() => notifyExchange(exchange, "sms.exchangeOpened").catch((e) =>
      console.error("[Exchange] opened SMS failed:", exchange.id, e)
    ));
    return Response.json(exchange, { status: 201 });
  } catch (e) {
    if (e instanceof ExchangeError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[Exchange] create failed:", e);
    return Response.json({ error: "פתיחת קריאת ההחלפה נכשלה — נסו שוב" }, { status: 500 });
  }
}
