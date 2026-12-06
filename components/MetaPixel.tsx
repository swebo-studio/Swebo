"use client";
import { useEffect, useRef } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { META_PENDING_KEY, META_PIXEL_ID, META_PIXEL_LIVE, isTrackedPath, trackPageView } from "@/lib/metaPixel";

// Sends the events that fired before fbq existed (see lib/metaPixel.ts).
const FLUSH = `var q=window.${META_PENDING_KEY}||[];window.${META_PENDING_KEY}=[];
for(var i=0;i<q.length;i++)fbq.apply(null,q[i]);`;

// Meta's standard base code, minus its PageView: the effect below sends that,
// once on load and again on each client-side navigation, which the snippet
// alone would miss.
const BASE_CODE = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${META_PIXEL_ID}');
${FLUSH}`;

// In development the events go to the console instead of to Meta, so testing
// locally never shows up as visits and purchases in the ads account.
const DEV_STUB = `window.fbq=function(){console.debug.apply(console,['[Meta Pixel]'].concat([].slice.call(arguments)))};
${FLUSH}`;

export default function MetaPixel() {
  const pathname = usePathname();
  const tracked = isTrackedPath(pathname);

  // One per page — React's development double-run of effects must not count twice
  const lastTracked = useRef("");
  useEffect(() => {
    if (!tracked || lastTracked.current === pathname) return;
    lastTracked.current = pathname;
    trackPageView();
  }, [pathname, tracked]);

  // Never loaded on the admin. Once loaded it stays for the visit, and the
  // events above simply stop firing on admin pages.
  if (!tracked) return null;
  return (
    <Script id="meta-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: META_PIXEL_LIVE ? BASE_CODE : DEV_STUB }} />
  );
}
