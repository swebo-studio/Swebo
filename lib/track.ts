/**
 * The storefront's tracking calls. Each one feeds both the Meta Pixel (the ad
 * campaigns, lib/metaPixel.ts) and the shop's own analytics (lib/visit.ts),
 * so the two always count the same moments.
 */
import * as pixel from "@/lib/metaPixel";
import { recordEvent } from "@/lib/visit";

export { trackPurchase } from "@/lib/metaPixel";

export function trackPageView() {
  pixel.trackPageView();
  recordEvent("pageview");
}

export function trackViewContent(product: { id: string; nameHe: string; price: number }) {
  pixel.trackViewContent(product);
  recordEvent("view_content", { productId: product.id, value: product.price });
}

/** `cartValue` is the cart's total with this item in it — what is left behind if it is abandoned. */
export function trackAddToCart(item: pixel.PixelItem, cartValue: number) {
  pixel.trackAddToCart(item);
  recordEvent("add_to_cart", { productId: item.productId, value: cartValue });
}

export function trackInitiateCheckout(items: pixel.PixelItem[], value: number) {
  pixel.trackInitiateCheckout(items, value);
  recordEvent("initiate_checkout", { value });
}
