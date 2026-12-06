"use client";
import { useEffect } from "react";
import { trackPurchase, type PixelItem } from "@/lib/metaPixel";

/**
 * Sends the pixel's Purchase for an order the customer has just paid. The
 * order page renders it only on the payment's own success return, and this
 * browser remembers the orders it reported, so reloading the page or opening
 * it later from the SMS link does not count the sale again.
 */
export default function PurchaseTracker({ orderId, items, value }: { orderId: string; items: PixelItem[]; value: number }) {
  useEffect(() => {
    const key = `meta_purchase_${orderId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {}
    trackPurchase(orderId, items, value);
  }, [orderId]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
