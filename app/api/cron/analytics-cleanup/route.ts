import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

const DAY = 24 * 60 * 60_000;
/** Visits and the sales funnel: long enough to compare a season with last year's */
const KEEP_EVENTS_DAYS = 400;
/** Load times and errors only matter while they are being fixed */
const KEEP_DIAGNOSTICS_DAYS = 120;
const DIAGNOSTIC_TYPES = ["vitals", "client_error", "checkout_error", "not_found", "server_error", "payment_issue"];

/** Daily (vercel.json): keeps the analytics tables from growing without end. */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (process.env.CRON_SECRET && auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const now = Date.now();
  const [diagnostics, events, changes] = await Promise.all([
    prisma.analyticsEvent.deleteMany({
      where: { type: { in: DIAGNOSTIC_TYPES }, createdAt: { lt: new Date(now - KEEP_DIAGNOSTICS_DAYS * DAY) } },
    }),
    prisma.analyticsEvent.deleteMany({ where: { createdAt: { lt: new Date(now - KEEP_EVENTS_DAYS * DAY) } } }),
    prisma.changeLog.deleteMany({ where: { createdAt: { lt: new Date(now - KEEP_EVENTS_DAYS * DAY) } } }),
  ]);
  return Response.json({ ok: true, deleted: diagnostics.count + events.count + changes.count });
}
