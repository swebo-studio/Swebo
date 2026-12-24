import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

/** Ticks a notepad note off, or back on ({ done: false }). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const done = body?.done !== false;
  const res = await prisma.adminTask.updateMany({
    where: { id },
    data: done ? { doneAt: new Date(), doneBy: session.user?.name ?? "admin" } : { doneAt: null, doneBy: null },
  });
  if (res.count === 0) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
}
