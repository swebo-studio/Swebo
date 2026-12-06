/**
 * Meta (Facebook / Instagram) Pixel — the browser half of the ads tracking.
 * The base code is loaded by components/MetaPixel.tsx; these helpers send the
 * shop's events through it. The server half, the Conversions API Purchase, is
 * lib/metaCapi.ts: both send the order id as the event id, so Meta counts a
 * purchase once even when it arrives from both.
 */

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || "1174495941693793";

/** Every price in the shop is in shekels. */
export const META_CURRENCY = "ILS";

/** Development sends nothing to Meta: the events are only logged to the console. */
export const META_PIXEL_LIVE = process.env.NODE_ENV === "production";

/**
 * Calls made before the base code has run wait here — the first PageView and
 * a product page's ViewContent fire from effects that can beat the script.
 * components/MetaPixel.tsx sends them right after init.
 */
export const META_PENDING_KEY = "__metaPixelPending";

type Fbq = (...args: unknown[]) => void;
type PixelWindow = Window & { fbq?: Fbq; [META_PENDING_KEY]?: unknown[][] };

/** The admin is not part of the shop and must not be counted as visits. */
export function isTrackedPath(pathname: string): boolean {
  return !(pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/admin-login");
}

function send(...args: unknown[]) {
  if (typeof window === "undefined") return;
  const w = window as PixelWindow;
  if (w.fbq) w.fbq(...args);
  else (w[META_PENDING_KEY] ??= []).push(args);
}

export function trackPageView() {
  send("track", "PageView");
}

export interface PixelItem {
  productId: string;
  nameHe?: string;
  price: number;
  quantity: number;
}

function itemData(items: PixelItem[]) {
  return {
    content_ids: [...new Set(items.map((i) => i.productId))],
    contents: items.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.price })),
    content_type: "product",
    num_items: items.reduce((s, i) => s + i.quantity, 0),
    currency: META_CURRENCY,
  };
}

export function trackViewContent(product: { id: string; nameHe: string; price: number }) {
  send("track", "ViewContent", {
    content_ids: [product.id],
    content_name: product.nameHe,
    content_type: "product",
    value: product.price,
    currency: META_CURRENCY,
  });
}

export function trackAddToCart(item: PixelItem) {
  send("track", "AddToCart", {
    ...itemData([item]),
    content_name: item.nameHe,
    value: item.price * item.quantity,
  });
}

export function trackInitiateCheckout(items: PixelItem[], value: number) {
  send("track", "InitiateCheckout", { ...itemData(items), value });
}

/**
 * The order id is the event id: the Conversions API sends the same Purchase
 * from the server with it, and Meta keeps one of the two.
 */
export function trackPurchase(orderId: string, items: PixelItem[], value: number) {
  send("track", "Purchase", { ...itemData(items), value }, { eventID: orderId });
}
