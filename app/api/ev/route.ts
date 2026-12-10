import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { adminSession } from "@/lib/auth";
import type { ClientEventType } from "@/lib/visit";

/**
 * Receives the storefront's analytics events (lib/visit.ts). Deliberately not
 * called "analytics" or "track": ad blockers drop requests by names like those.
 * Always answers 204 — a visitor's page has nothing to do with the result.
 */

const CLIENT_TYPES = new Set<ClientEventType>([
  "pageview", "view_content", "add_to_cart", "initiate_checkout",
  "vitals", "client_error", "checkout_error", "not_found",
]);
const SOURCES = new Set(["meta", "google", "organic", "direct"]);
const DEVICES = new Set(["mobile", "desktop"]);
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|preview|monitor|curl|wget|python|node-fetch/i;
const MAX_BODY = 4_000;

const done = () => new Response(null, { status: 204 });

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value ? value.slice(0, max) : null;
}

export async function POST(req: NextRequest) {
  if (BOT_UA.test(req.headers.get("user-agent") || "")) return done();

  const raw = await req.text();
  if (raw.length > MAX_BODY) return done();
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return done(); }
  if (!body || typeof body !== "object") return done();

  const type = body.type as ClientEventType;
  if (!CLIENT_TYPES.has(type)) return done();

  // The store's own people browsing the shop are not customers
  if (await adminSession()) return done();

  const value = typeof body.value === "number" && Number.isFinite(body.value) ? body.value : null;
  const data = body.data && typeof body.data === "object" && JSON.stringify(body.data).length <= 1_000
    ? (body.data as object)
    : undefined;

  try {
    await prisma.analyticsEvent.create({
      data: {
        type,
        sessionId: str(body.sessionId, 64),
        visitorId: str(body.visitorId, 64),
        source: SOURCES.has(body.source as string) ? (body.source as string) : null,
        sourceDetail: str(body.sourceDetail, 100),
        device: DEVICES.has(body.device as string) ? (body.device as string) : null,
        path: str(body.path, 200),
        productId: str(body.productId, 40),
        value,
        ...(data ? { data } : {}),
      },
    });
  } catch (e) {
    console.error("[Analytics] event not saved:", e);
  }
  return done();
}
