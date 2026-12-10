"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { isTrackedPath } from "@/lib/metaPixel";
import { trackPageView } from "@/lib/track";
import { recordEvent } from "@/lib/visit";

// The page this tab loaded on, and how long its server took — sent along with
// that page's largest-paint time, the load time the analytics page reports.
const loadTiming: { path?: string; ttfb?: number } = {};

// Module-level so its reference never changes (useReportWebVitals would
// otherwise report the same metrics again).
function onWebVital(metric: { name: string; value: number; rating: string }) {
  if (metric.name === "TTFB") {
    loadTiming.path ??= location.pathname;
    loadTiming.ttfb = Math.round(metric.value);
    return;
  }
  if (metric.name !== "LCP") return;
  const path = loadTiming.path ?? location.pathname;
  if (!isTrackedPath(path)) return;
  recordEvent("vitals", { path, data: { lcp: Math.round(metric.value), ttfb: loadTiming.ttfb, rating: metric.rating } });
}

/** Connection drops on the visitor's side, not faults in the site. */
const NETWORK_NOISE = /Failed to fetch|Load failed|NetworkError|network error|AbortError|The operation was aborted/i;
const MAX_ERRORS_PER_LOAD = 5;

/**
 * Storefront analytics: a page view per page, the landing page's load time,
 * and errors that broke something in the visitor's browser. Nothing on the
 * admin.
 */
export default function SiteAnalytics() {
  const pathname = usePathname();
  const tracked = isTrackedPath(pathname);
  useReportWebVitals(onWebVital);

  // One per page — React's development double-run of effects must not count twice
  const lastTracked = useRef("");
  useEffect(() => {
    if (!tracked || lastTracked.current === pathname) return;
    lastTracked.current = pathname;
    trackPageView();
  }, [pathname, tracked]);

  useEffect(() => {
    const seen = new Set<string>();
    function report(message: string) {
      if (!isTrackedPath(location.pathname) || seen.size >= MAX_ERRORS_PER_LOAD) return;
      const text = message.slice(0, 300);
      if (!text || seen.has(text) || NETWORK_NOISE.test(text)) return;
      seen.add(text);
      recordEvent("client_error", { data: { message: text } });
    }
    function onError(e: ErrorEvent) {
      // Cross-origin scripts (the pixel, browser extensions) report only
      // "Script error." — not ours to fix
      if (!e.message || e.message === "Script error.") return;
      if (e.filename && !e.filename.startsWith(location.origin)) return;
      report(e.message);
    }
    function onRejection(e: PromiseRejectionEvent) {
      const reason = e.reason;
      report(reason instanceof Error ? reason.message : String(reason ?? ""));
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
