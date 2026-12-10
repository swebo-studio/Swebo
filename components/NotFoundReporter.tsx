"use client";
import { useEffect } from "react";
import { isTrackedPath } from "@/lib/metaPixel";
import { recordEvent } from "@/lib/visit";

/** Puts a broken link — an old product, a mistyped ad URL — on the analytics page. */
export default function NotFoundReporter() {
  useEffect(() => {
    if (!isTrackedPath(location.pathname)) return;
    let from = "";
    try { from = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch {}
    recordEvent("not_found", { data: { from } });
  }, []);
  return null;
}
