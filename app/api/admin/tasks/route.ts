import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";

/** The admin's notepad (lib/adminTasks): every open note, and the last done ones. */
export async function GET() {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const [open, done] = await Promise.all([
    prisma.adminTask.findMany({ where: { doneAt: null }, orderBy: { createdAt: "desc" } }),
    prisma.adminTask.findMany({ where: { doneAt: { not: null } }, orderBy: { doneAt: "desc" }, take: 30 }),
  ]);
  return Response.json({ open, done });
}
