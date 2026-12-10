import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";

export async function GET() {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const phones = await prisma.adminPhone.findMany({ orderBy: { createdAt: "asc" } });
  return Response.json(phones);
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { phone: rawPhone, label, role } = await req.json();
  const phone = String(rawPhone || "").replace(/\D/g, "").replace(/^972/, "0");
  if (!phone) return Response.json({ error: "נדרש מספר טלפון" }, { status: 400 });

  try {
    const created = await prisma.adminPhone.create({ data: { phone, label: label || null, role: role === "analytics" ? "analytics" : "admin" } });
    return Response.json(created);
  } catch {
    return Response.json({ error: "מספר טלפון זה כבר קיים" }, { status: 409 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id, orderSms, role } = await req.json();
  if (!id) return Response.json({ error: "נדרש מזהה" }, { status: 400 });

  if (role === "admin" || role === "analytics") {
    // An analytics-only number never gets the order texts. A role change
    // takes effect at that number's next login.
    const updated = await prisma.adminPhone.update({
      where: { id },
      data: role === "analytics" ? { role, orderSms: false } : { role },
    });
    return Response.json(updated);
  }

  if (typeof orderSms !== "boolean") return Response.json({ error: "נדרש מזהה" }, { status: 400 });
  const { count } = await prisma.adminPhone.updateMany({ where: { id, role: "admin" }, data: { orderSms } });
  if (count === 0) return Response.json({ error: "למספר עם גישה לאנליטיקס בלבד אין הודעות על הזמנות" }, { status: 400 });
  return Response.json(await prisma.adminPhone.findUnique({ where: { id } }));
}

export async function DELETE(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await req.json();
  if (!id) return Response.json({ error: "נדרש מזהה" }, { status: 400 });

  await prisma.adminPhone.delete({ where: { id } });
  return Response.json({ ok: true });
}
