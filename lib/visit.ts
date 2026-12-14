/**
 * The shop's own visit tracking, for the analytics page (/admin/analytics).
 * Browser-only. Everything here is anonymous: a random id per browser, a
 * random id per visit, and where that visit came from — no names, phones or
 * IP addresses. Events go to /api/ev.
 */

export type VisitSource = "meta" | "google" | "organic" | "direct";
export type Device = "mobile" | "desktop";

export interface Visit {
  id: string;
  source: VisitSource;
  /** utm_source / utm_medium, or the referring site */
  detail: string;
  /** Last activity, ms — a visit ends after 30 idle minutes */
  last: number;
}

const VISIT_KEY = "swebo_visit";
const VISITOR_KEY = "swebo_vid";
const VISIT_IDLE_MS = 30 * 60_000;

function randomId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`; }
}

function readJson<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) || "null") as T | null; } catch { return null; }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); } catch {}
}

/**
 * Where the visit landing on this URL came from. Meta and Google cover both
 * their ads and their unpaid links (utm_medium=paid on the ad links tells
 * them apart in the detail); "organic" is every other site or app that sent
 * the visitor; "direct" is a typed address, a bookmark, or an app that
 * passes no referrer.
 */
function classify(url: URL, referrer: string): { source: VisitSource; detail: string } | null {
  const p = url.searchParams;
  const utmSource = (p.get("utm_source") || "").toLowerCase().slice(0, 40);
  const utmMedium = (p.get("utm_medium") || "").toLowerCase().slice(0, 40);
  const utm = utmSource ? (utmMedium ? `${utmSource} / ${utmMedium}` : utmSource) : "";

  let refHost = "";
  try {
    const ref = referrer ? new URL(referrer) : null;
    if (ref && ref.host !== url.host) refHost = ref.hostname.replace(/^www\./, "");
  } catch {}
  // Coming back from the payment page continues the visit that sent the
  // customer there; treating Hyp as a new source would lose the ad they came from
  if (/(^|\.)hyp\.co\.il$/.test(refHost) && !utmSource) return null;

  const fromMeta = p.has("fbclid") || /^(fb|facebook|ig|instagram|meta)\b/.test(utmSource)
    || /(^|\.)(facebook|instagram|messenger)\.com$|(^|\.)fb\.(com|me)$/.test(refHost);
  if (fromMeta) return { source: "meta", detail: utm || refHost || "fbclid" };

  const fromGoogle = p.has("gclid") || p.has("gbraid") || p.has("wbraid") || /^google\b/.test(utmSource)
    || /(^|\.)google\.[a-z.]+$/.test(refHost);
  if (fromGoogle) return { source: "google", detail: utm || (p.has("gclid") ? "google / ads" : refHost) };

  if (utm || refHost) return { source: "organic", detail: utm || refHost };
  return null;
}

let current: Visit | null = null;

/**
 * This tab's visit: the stored one while it is fresh, or a new one. A full
 * page load that arrives from a different source (a new ad click, another
 * site) starts a new visit even inside the 30 minutes.
 */
export function getVisit(): Visit {
  if (current && Date.now() - current.last < VISIT_IDLE_MS) return current;

  const landing = current ? null : classify(new URL(location.href), document.referrer);
  const stored = readJson<Visit>(VISIT_KEY);
  const fresh = stored && Date.now() - stored.last < VISIT_IDLE_MS;
  const sameSource = !landing || (stored && stored.source === landing.source && stored.detail === landing.detail);

  current = fresh && sameSource && stored
    ? stored
    : { id: randomId(), source: landing?.source ?? "direct", detail: landing?.detail ?? "", last: Date.now() };
  return current;
}

function getVisitorId(): string {
  let id = "";
  try { id = localStorage.getItem(VISITOR_KEY) || ""; } catch {}
  if (!id) { id = randomId(); write(VISITOR_KEY, id); }
  return id;
}

export function getDevice(): Device {
  const ua = navigator.userAgent;
  // iPads ask for the desktop site and say "Macintosh"; their touch screen gives them away
  const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return mobile ? "mobile" : "desktop";
}

/** Sent with a new order, so the analytics page can tie the sale to its visit. */
export function visitForOrder(): { id: string; source: VisitSource; detail: string; device: Device } | undefined {
  if (typeof window === "undefined") return undefined;
  const v = getVisit();
  return { id: v.id, source: v.source, detail: v.detail, device: getDevice() };
}

export type ClientEventType =
  | "pageview" | "view_content" | "add_to_cart" | "initiate_checkout"
  | "vitals" | "client_error" | "checkout_error" | "not_found";

/** `path` defaults to the current page; a load-time measurement passes the page it measured. */
export function recordEvent(type: ClientEventType, fields: { productId?: string; value?: number; path?: string; data?: Record<string, unknown> } = {}) {
  if (typeof window === "undefined") return;
  if (navigator.webdriver) return; // automated browsers are not visitors
  const visit = getVisit();
  visit.last = Date.now();
  write(VISIT_KEY, visit);

  const body = JSON.stringify({
    type,
    sessionId: visit.id,
    visitorId: getVisitorId(),
    source: visit.source,
    sourceDetail: visit.detail,
    device: getDevice(),
    path: location.pathname,
    ...fields,
  });
  try {
    if (navigator.sendBeacon?.("/api/ev", body)) return;
  } catch {}
  fetch("/api/ev", { method: "POST", body, keepalive: true }).catch(() => {});
}
