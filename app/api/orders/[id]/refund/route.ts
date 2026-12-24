import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { cancelOrder, OrderCancelError, parseOrderCancel } from "@/lib/orderCancel";

type Ctx = { params: Promise<{ id: string }> };

/** "ביטול הזמנה / החזר" — cancels the order and records the refund (lib/orderCancel). No HFD, no SMS. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = parseOrderCancel(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    return Response.json(await cancelOrder(id, parsed.input));
  } catch (e) {
    if (e instanceof OrderCancelError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[Order refund] failed:", id, e);
    return Response.json({ error: "ביטול ההזמנה נכשל — נסו שוב" }, { status: 500 });
  }
}
