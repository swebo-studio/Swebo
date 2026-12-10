"use client";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { META_PENDING_KEY, META_PIXEL_ID, META_PIXEL_LIVE, isTrackedPath } from "@/lib/metaPixel";

// Sends the events that fired before fbq existed (see lib/metaPixel.ts).
const FLUSH = `var q=window.${META_PENDING_KEY}||[];window.${META_PENDING_KEY}=[];
for(var i=0;i<q.length;i++)fbq.apply(null,q[i]);`;

// Meta's standard base code, minus its PageView: components/SiteAnalytics.tsx
// sends that, once on load and again on each client-side navigation, which
// the snippet alone would miss.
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

/** Loads the pixel's base code — never on the admin. */
export default function MetaPixel() {
  const pathname = usePathname();
  // Once loaded it stays for the visit; the events simply stop firing on admin pages.
  if (!isTrackedPath(pathname)) return null;
  return (
    <Script id="meta-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: META_PIXEL_LIVE ? BASE_CODE : DEV_STUB }} />
  );
}
