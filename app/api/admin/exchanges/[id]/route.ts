import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { applyExchangeAction, ExchangeError, parseExchangeAction } from "@/lib/exchanges";

type Ctx = { params: Promise<{ id: string }> };

/** One step of an exchange: a stage, the returned items' check, a cancel, or its details */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const action = parseExchangeAction(await req.json().catch(() => null));
  if (!action) return Response.json({ error: "פעולה לא תקינה" }, { status: 400 });
  try {
    return Response.json(await applyExchangeAction(id, action));
  } catch (e) {
    if (e instanceof ExchangeError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[Exchange] action failed:", id, e);
    return Response.json({ error: "העדכון נכשל — נסו שוב" }, { status: 500 });
  }
}
