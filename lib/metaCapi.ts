import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { META_CURRENCY, META_PIXEL_ID } from "@/lib/metaPixel";

/**
 * Meta Conversions API — the server's copy of the Purchase event. It reaches
 * Meta even when the customer's browser blocks the pixel or closes before the
 * order page loads. It carries the order id as its event id, as the pixel's
 * Purchase does (lib/metaPixel.ts), so Meta counts the sale once.
 *
 * Off until META_CAPI_ACCESS_TOKEN is set (Events Manager → the pixel →
 * Settings → Conversions API → Generate access token). With
 * META_CAPI_TEST_EVENT_CODE set too, events land only in Events Manager's
 * "Test events" tab, for checking the setup.
 */

const GRAPH_URL = `https://graph.facebook.com/v24.0/${META_PIXEL_ID}/events`;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://swebo.co.il";

/** What the paying customer's browser tells us, when it is their request that confirms payment. */
export interface MetaBrowserContext {
  ip?: string;
  userAgent?: string;
  /** The pixel's _fbp cookie: ties this event to the visitor the pixel saw */
  fbp?: string;
  /** The _fbc cookie: the ad click that brought them, when there was one */
  fbc?: string;
}

export function metaBrowserContext(req: NextRequest): MetaBrowserContext {
  return {
    ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
    userAgent: req.headers.get("user-agent") || undefined,
    fbp: req.cookies.get("_fbp")?.value,
    fbc: req.cookies.get("_fbc")?.value,
  };
}

interface PurchaseOrder {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  total: number;
  items: { productId: string | null; id: string; quantity: number; price: number }[];
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Meta wants digits with the country code: 050-123-4567 → 972501234567. */
function normalizePhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("972")) return digits;
  if (digits.startsWith("0")) return `972${digits.slice(1)}`;
  return digits;
}

function userData(order: PurchaseOrder, browser: MetaBrowserContext) {
  const email = order.customerEmail.trim().toLowerCase();
  const phone = normalizePhone(order.customerPhone);
  const [first, ...rest] = order.customerName.trim().toLowerCase().split(/\s+/);
  const last = rest.join(" ");
  return {
    ...(email ? { em: [sha256(email)] } : {}),
    ...(phone ? { ph: [sha256(phone)] } : {}),
    ...(first ? { fn: [sha256(first)] } : {}),
    ...(last ? { ln: [sha256(last)] } : {}),
    country: [sha256("il")],
    ...(browser.ip ? { client_ip_address: browser.ip } : {}),
    ...(browser.userAgent ? { client_user_agent: browser.userAgent } : {}),
    ...(browser.fbp ? { fbp: browser.fbp } : {}),
    ...(browser.fbc ? { fbc: browser.fbc } : {}),
  };
}

/** Sends the order's Purchase. Does nothing while the access token is not set. */
export async function sendMetaPurchase(order: PurchaseOrder, browser: MetaBrowserContext = {}): Promise<void> {
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  if (!token) return;

  const items = order.items.map((i) => ({ id: i.productId ?? i.id, quantity: i.quantity, item_price: i.price }));
  const body = {
    data: [{
      event_name: "Purchase",
      event_time: Math.floor(Date.now() / 1000),
      event_id: order.id,
      action_source: "website",
      event_source_url: `${SITE_URL}/order/${order.id}`,
      user_data: userData(order, browser),
      custom_data: {
        currency: META_CURRENCY,
        value: order.total,
        order_id: order.id,
        content_type: "product",
        content_ids: [...new Set(items.map((i) => i.id))],
        contents: items,
        num_items: items.reduce((s, i) => s + i.quantity, 0),
      },
    }],
    ...(process.env.META_CAPI_TEST_EVENT_CODE ? { test_event_code: process.env.META_CAPI_TEST_EVENT_CODE } : {}),
    access_token: token,
  };

  const res = await fetch(GRAPH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Meta CAPI ${res.status}: ${(await res.text()).slice(0, 500)}`);
  }
}
