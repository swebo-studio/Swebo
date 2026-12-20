import { NextRequest, after } from "next/server";
import { auth } from "@/lib/auth";
import { createManualOrder, OrderEditError, parseManualOrder } from "@/lib/orderEdit";
import { fulfillPaidOrder } from "@/lib/fulfillOrder";

/**
 * An order an admin enters by hand in the dashboard ("הזמנה חדשה"). Full
 * admins only: auth() is null for an analytics-only login. It lives under
 * /api/admin so it keeps working while the site lock is on.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = parseManualOrder(await req.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    const order = await createManualOrder(parsed.input);
    // Approved at creation: stock, the customer's confirmation SMS, the
    // admins' SMS and (when chosen) the HFD shipment — as a payment would
    if (order.status === "paid") {
      after(() => fulfillPaidOrder(order.id).catch((e) =>
        console.error("[Manual order] fulfillment failed:", order.id, e)
      ));
    }
    return Response.json(order, { status: 201 });
  } catch (e) {
    if (e instanceof OrderEditError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[Manual order] create failed:", e);
    return Response.json({ error: "יצירת ההזמנה נכשלה — נסו שוב" }, { status: 500 });
  }
}
