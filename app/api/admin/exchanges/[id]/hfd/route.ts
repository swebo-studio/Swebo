import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { ExchangeError, shipExchangeWithHfd } from "@/lib/exchanges";

type Ctx = { params: Promise<{ id: string }> };

/** Opens an HFD home delivery for the exchange's replacement — the admin's button only */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    return Response.json({ exchange: await shipExchangeWithHfd(id) });
  } catch (e) {
    if (e instanceof ExchangeError) return Response.json({ error: e.message }, { status: 400 });
    console.error("[Exchange] HFD failed:", id, e);
    return Response.json({ error: "פתיחת המשלוח ב-HFD נכשלה — נסו שוב" }, { status: 500 });
  }
}
