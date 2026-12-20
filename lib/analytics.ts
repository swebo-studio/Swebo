import { prisma } from "@/lib/db";
import { CHANNELS, channelOf, isPaidDetail, type Channel } from "@/lib/channel";

/**
 * Everything /admin/analytics shows, for one date range. Orders, products,
 * stock and coupons come from the store's own records and go back as far as
 * they do; visits, the funnel, devices, load times and errors come from
 * AnalyticsEvent (lib/visit.ts) and start the day it went live; changes come
 * from ChangeLog. Aggregates only — no customer appears anywhere in it.
 */

export const RANGE_DAYS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** A cart or an unpaid order younger than this may still turn into a sale */
const ABANDON_AFTER = HOUR;
/** Sizes at or below this are "running low" — the admin dashboard's threshold */
const LOW_STOCK = 3;
/** Largest-paint time past which a page counts as slow (Google's "poor") */
const SLOW_LCP_MS = 4000;

/** Most orders listed in "orders from Meta ads" */
const META_AD_ORDERS_LIMIT = 100;

const n = (v: unknown) => Number(v ?? 0);

interface Period { from: Date; to: Date }

/** Visits, orders and conversion for one period — computed for this one and the one before, to compare. */
async function headline({ from, to }: Period) {
  const [visitRows, orderRows] = await Promise.all([
    prisma.$queryRaw<{ device: string | null; visits: number; visitors: number }[]>`
      SELECT device, count(DISTINCT "sessionId")::int AS visits, count(DISTINCT "visitorId")::int AS visitors
      FROM "AnalyticsEvent"
      WHERE type = 'pageview' AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY device`,
    prisma.$queryRaw<{ device: string | null; tracked: boolean; orders: number; revenue: number }[]>`
      SELECT device, ("visitId" IS NOT NULL) AS tracked, count(*)::int AS orders, coalesce(sum(total), 0)::float AS revenue
      FROM "Order"
      WHERE status = 'paid' AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY device, tracked`,
  ]);

  const visitsBy = (d?: string) => visitRows.filter((r) => !d || r.device === d).reduce((s, r) => s + n(r.visits), 0);
  // Conversion counts only orders placed through a tracked visit, so a range
  // reaching back before tracking began does not divide old sales by no visits.
  const trackedOrdersBy = (d?: string) => orderRows.filter((r) => r.tracked && (!d || r.device === d)).reduce((s, r) => s + n(r.orders), 0);
  const rate = (orders: number, visits: number) => (visits > 0 ? orders / visits : null);

  const orders = orderRows.reduce((s, r) => s + n(r.orders), 0);
  const revenue = orderRows.reduce((s, r) => s + n(r.revenue), 0);
  return {
    visits: visitsBy(),
    visitors: visitRows.reduce((s, r) => s + n(r.visitors), 0),
    orders,
    revenue,
    aov: orders > 0 ? revenue / orders : null,
    /** Paid orders that came through a tracked visit: the top of each conversion rate. */
    trackedOrders: trackedOrdersBy(),
    trackedOrdersMobile: trackedOrdersBy("mobile"),
    trackedOrdersDesktop: trackedOrdersBy("desktop"),
    conversion: rate(trackedOrdersBy(), visitsBy()),
    conversionMobile: rate(trackedOrdersBy("mobile"), visitsBy("mobile")),
    conversionDesktop: rate(trackedOrdersBy("desktop"), visitsBy("desktop")),
    visitsMobile: visitsBy("mobile"),
    visitsDesktop: visitsBy("desktop"),
  };
}

export type Headline = Awaited<ReturnType<typeof headline>>;

/** Groups a page path into the kind of page it is, for load times and errors. */
const PAGE_KIND_SQL = `CASE
  WHEN path = '/' THEN 'home'
  WHEN path LIKE '/product/%' THEN 'product'
  WHEN path = '/cart' THEN 'cart'
  WHEN path = '/checkout' THEN 'checkout'
  WHEN path LIKE '/order/%' THEN 'order'
  WHEN path LIKE '/info/%' THEN 'info'
  ELSE coalesce(path, '') END`;

/** Midnight in Israel at the start of the given calendar day (YYYY-MM-DD). */
function israelMidnight(isoDay: string): Date {
  const noon = new Date(`${isoDay}T12:00:00Z`);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", timeZoneName: "longOffset" })
    .formatToParts(noon).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") || "+02:00";
  return new Date(`${isoDay}T00:00:00${offset}`);
}

export async function getAnalytics(days: RangeDays) {
  const now = new Date();
  // "7 days" = today so far plus the 6 whole days before it, from midnight, so
  // the totals match the day-by-day rows. The comparison is the same days one
  // period earlier, up to the same hour, so both sides cover equal time.
  const firstDay = new Date(now.getTime() - (days - 1) * DAY).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const period: Period = { from: israelMidnight(firstDay), to: now };
  const previous: Period = { from: new Date(period.from.getTime() - days * DAY), to: new Date(now.getTime() - days * DAY) };
  const { from, to } = period;
  const abandonedBefore = new Date(Math.min(to.getTime(), now.getTime() - ABANDON_AFTER));

  const [
    current, before, firstEvent,
    sourceRows, sourceDetailRows, dailyRows,
    funnelRows, revenueBySourceRows, metaOrderRows,
    abandonedCartRows, abandonedCheckoutRows,
    bestSellerRows, viewedRows,
    stockProducts, couponRows,
    failedOrders, stuckOrders, issueRows, slowRows, changes,
  ] = await Promise.all([
    headline(period),
    headline(previous),
    prisma.analyticsEvent.findFirst({ where: { type: "pageview" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),

    // 1. Traffic by source and link tags (a visit keeps one of each, so the
    //    groups add up), the biggest tags, visits per day (Israel time)
    prisma.$queryRaw<{ source: string | null; detail: string | null; visits: number }[]>`
      SELECT source, "sourceDetail" AS detail, count(DISTINCT "sessionId")::int AS visits
      FROM "AnalyticsEvent"
      WHERE type = 'pageview' AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY source, "sourceDetail"`,
    prisma.$queryRaw<{ source: string | null; detail: string | null; visits: number }[]>`
      SELECT source, "sourceDetail" AS detail, count(DISTINCT "sessionId")::int AS visits
      FROM "AnalyticsEvent"
      WHERE type = 'pageview' AND "createdAt" >= ${from} AND "createdAt" < ${to} AND coalesce("sourceDetail", '') <> ''
      GROUP BY source, "sourceDetail"
      ORDER BY visits DESC
      LIMIT 12`,
    prisma.$queryRaw<{ day: string; visits: number }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM-DD') AS day,
             count(DISTINCT "sessionId")::int AS visits
      FROM "AnalyticsEvent"
      WHERE type = 'pageview' AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY day`,

    // 2. The funnel: each visit counts at the furthest step it reached, and in
    // every step before it. A visit that came back with a cart saved from an
    // earlier visit and went straight to checkout still counts as "added to
    // cart", so no step can be larger than the one above it.
    prisma.$queryRaw<{ visits: number; viewed: number; carted: number; checkout: number; purchased: number }[]>`
      WITH s AS (
        SELECT "sessionId" AS sid,
               max(CASE type WHEN 'view_content' THEN 1 WHEN 'add_to_cart' THEN 2 WHEN 'initiate_checkout' THEN 3 ELSE 0 END) AS stage
        FROM "AnalyticsEvent"
        WHERE "sessionId" IS NOT NULL AND type IN ('pageview', 'view_content', 'add_to_cart', 'initiate_checkout')
          AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY "sessionId"
      ), paid AS (
        SELECT DISTINCT "visitId" AS sid FROM "Order"
        WHERE status = 'paid' AND "visitId" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" < ${to}
      )
      SELECT count(*)::int AS visits,
             count(*) FILTER (WHERE s.stage >= 1 OR paid.sid IS NOT NULL)::int AS viewed,
             count(*) FILTER (WHERE s.stage >= 2 OR paid.sid IS NOT NULL)::int AS carted,
             count(*) FILTER (WHERE s.stage >= 3 OR paid.sid IS NOT NULL)::int AS checkout,
             count(paid.sid)::int AS purchased
      FROM s LEFT JOIN paid ON paid.sid = s.sid`,
    // 3. Revenue by the source of the visit the order came from, and the
    //    orders that came from Meta's ads (no customer details)
    prisma.$queryRaw<{ source: string | null; detail: string | null; orders: number; revenue: number }[]>`
      SELECT CASE WHEN manual THEN 'manual' ELSE "visitSource" END AS source, "visitDetail" AS detail,
             count(*)::int AS orders, coalesce(sum(total), 0)::float AS revenue
      FROM "Order"
      WHERE status = 'paid' AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY 1, "visitDetail"`,
    prisma.order.findMany({
      where: { status: "paid", visitSource: "meta", createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, total: true, visitDetail: true, items: { select: { productName: true, quantity: true } } },
    }),

    // 5. Abandoned carts: per browser, the last cart it built in the range,
    //    unless that browser paid for an order afterwards (in any visit)
    prisma.$queryRaw<{ carts: number; amount: number; reachedCheckout: number }[]>`
      WITH last_cart AS (
        SELECT DISTINCT ON ("visitorId") "visitorId", value, type, "createdAt"
        FROM "AnalyticsEvent"
        WHERE type IN ('add_to_cart', 'initiate_checkout') AND "visitorId" IS NOT NULL
          AND "createdAt" >= ${from} AND "createdAt" < ${abandonedBefore}
        ORDER BY "visitorId", "createdAt" DESC
      )
      SELECT count(*)::int AS carts, coalesce(sum(value), 0)::float AS amount,
             count(*) FILTER (WHERE type = 'initiate_checkout')::int AS "reachedCheckout"
      FROM last_cart c
      WHERE NOT EXISTS (
        SELECT 1 FROM "Order" o
        JOIN "AnalyticsEvent" e ON e."sessionId" = o."visitId" AND e."visitorId" = c."visitorId"
        WHERE o.status = 'paid' AND o."createdAt" >= c."createdAt"
      )`,
    //    …and checkouts that got as far as an order but never paid, one per
    //    customer, unless that customer paid for another order afterwards
    prisma.$queryRaw<{ checkouts: number; amount: number }[]>`
      WITH unpaid AS (
        SELECT DISTINCT ON ("customerPhone") "customerPhone", total, "createdAt"
        FROM "Order"
        WHERE status IN ('pending', 'failed') AND NOT manual AND "createdAt" >= ${from} AND "createdAt" < ${abandonedBefore}
        ORDER BY "customerPhone", "createdAt" DESC
      )
      SELECT count(*)::int AS checkouts, coalesce(sum(total), 0)::float AS amount
      FROM unpaid u
      WHERE NOT EXISTS (
        SELECT 1 FROM "Order" o
        WHERE o."customerPhone" = u."customerPhone" AND o.status = 'paid' AND o."createdAt" >= u."createdAt"
      )`,

    // 6. Products: best sellers, and the most viewed with how many bought
    prisma.$queryRaw<{ productId: string | null; name: string; units: number; revenue: number }[]>`
      SELECT oi."productId", coalesce(nullif(max(oi."productName"), ''), max(p."nameHe"), 'מוצר שנמחק') AS name,
             sum(oi.quantity)::int AS units, sum(oi.price * oi.quantity)::float AS revenue
      FROM "OrderItem" oi
      JOIN "Order" o ON o.id = oi."orderId"
      LEFT JOIN "Product" p ON p.id = oi."productId"
      WHERE o.status = 'paid' AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
      GROUP BY oi."productId"
      ORDER BY units DESC, revenue DESC
      LIMIT 10`,
    prisma.$queryRaw<{ productId: string; name: string | null; views: number; carts: number; units: number }[]>`
      WITH views AS (
        SELECT "productId", count(DISTINCT "sessionId")::int AS views
        FROM "AnalyticsEvent"
        WHERE type = 'view_content' AND "productId" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY "productId"
      ), carts AS (
        SELECT "productId", count(DISTINCT "sessionId")::int AS carts
        FROM "AnalyticsEvent"
        WHERE type = 'add_to_cart' AND "productId" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY "productId"
      ), sold AS (
        SELECT oi."productId", sum(oi.quantity)::int AS units
        FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
        WHERE o.status = 'paid' AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
        GROUP BY oi."productId"
      )
      SELECT v."productId", p."nameHe" AS name, v.views, coalesce(c.carts, 0) AS carts, coalesce(s.units, 0) AS units
      FROM views v
      LEFT JOIN carts c ON c."productId" = v."productId"
      LEFT JOIN sold s ON s."productId" = v."productId"
      LEFT JOIN "Product" p ON p.id = v."productId"
      ORDER BY v.views DESC
      LIMIT 30`,

    // 7. Stock, as it is now
    prisma.product.findMany({
      where: { active: true },
      select: {
        id: true, nameHe: true, stock: true, preorder: true,
        colors: {
          orderBy: { sortOrder: "asc" },
          select: { nameHe: true, stock: true, sizes: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }], select: { size: true, stock: true } } },
        },
      },
      orderBy: { nameHe: "asc" },
    }),

    // 8. Coupons used on paid orders (a creator's code counts even when a
    //    promotion stopped it from discounting)
    prisma.$queryRaw<{ code: string; uses: number; revenue: number }[]>`
      SELECT coalesce("couponCode", "collabCode") AS code, count(*)::int AS uses, coalesce(sum(total), 0)::float AS revenue
      FROM "Order"
      WHERE status = 'paid' AND coalesce("couponCode", "collabCode") IS NOT NULL
        AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY code
      ORDER BY uses DESC, revenue DESC`,

    // 9. Issues
    prisma.order.count({ where: { status: "failed", createdAt: { gte: from, lt: to } } }),
    prisma.order.count({ where: { status: "pending", manual: false, createdAt: { gte: from, lt: abandonedBefore } } }),
    prisma.$queryRawUnsafe<{ type: string; kind: string; message: string | null; count: number; last: Date }[]>(`
      SELECT type,
             -- a broken link is about its exact address; the rest, the kind of page
             CASE WHEN type = 'not_found' THEN coalesce(path, '') ELSE ${PAGE_KIND_SQL} END AS kind,
             coalesce(data->>'message', data->>'from', '') AS message,
             count(*)::int AS count, max("createdAt") AS last
      FROM "AnalyticsEvent"
      WHERE type IN ('server_error', 'client_error', 'checkout_error', 'payment_issue', 'not_found')
        AND "createdAt" >= $1 AND "createdAt" < $2
      GROUP BY type, kind, message
      ORDER BY count DESC, last DESC
      LIMIT 60`, from, to),
    prisma.$queryRawUnsafe<{ kind: string; loads: number; p75: number | null; slow: number }[]>(`
      SELECT ${PAGE_KIND_SQL} AS kind, count(*)::int AS loads,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY (data->>'lcp')::float) AS p75,
             count(*) FILTER (WHERE (data->>'lcp')::float > ${SLOW_LCP_MS})::int AS slow
      FROM "AnalyticsEvent"
      WHERE type = 'vitals' AND "createdAt" >= $1 AND "createdAt" < $2
      GROUP BY kind
      ORDER BY loads DESC`, from, to),

    // 10. What changed in the store
    prisma.changeLog.findMany({ where: { createdAt: { gte: from, lt: to } }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);

  // Visits per day, with the days nobody came filled in as zero. Days before
  // tracking began are marked unmeasured, so they never read as "no visitors".
  const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const firstMeasuredDay = firstEvent ? dayKey(firstEvent.createdAt) : null;
  const dailyMap = new Map(dailyRows.map((r) => [r.day, n(r.visits)]));
  const daily = Array.from({ length: days }, (_, i) => {
    const day = dayKey(new Date(to.getTime() - (days - 1 - i) * DAY));
    return { day, visits: dailyMap.get(day) ?? 0, measured: firstMeasuredDay != null && day >= firstMeasuredDay };
  });

  const byChannel = () => Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<Channel, number>;
  const visitsByChannel = byChannel();
  for (const r of sourceRows) visitsByChannel[channelOf(r.source ?? "direct", r.detail) ?? "direct"] += n(r.visits);
  const ordersByChannel = byChannel(), revenueByChannel = byChannel();
  for (const r of revenueBySourceRows) {
    const c = channelOf(r.source, r.detail);
    if (!c) continue;
    ordersByChannel[c] += n(r.orders);
    revenueByChannel[c] += n(r.revenue);
  }
  const metaAdOrders = metaOrderRows
    .filter((o) => isPaidDetail(o.visitDetail))
    .slice(0, META_AD_ORDERS_LIMIT)
    .map((o) => ({
      ref: o.id.slice(-6).toUpperCase(),
      at: o.createdAt,
      total: o.total,
      tags: o.visitDetail ?? "",
      items: o.items.reduce((s, i) => s + i.quantity, 0),
      products: [...new Set(o.items.map((i) => i.productName))].join(", "),
    }));

  const f = funnelRows[0];
  // Orders an admin entered by hand came from no visit, so they stay out of the store's conversion
  const trackedPurchases = revenueBySourceRows.filter((r) => r.source && r.source !== "manual").reduce((s, r) => s + n(r.orders), 0);

  // Stock: sizes sold out or running low, per product and colour
  const stock: { productId: string; name: string; variant: string; units: number }[] = [];
  for (const p of stockProducts) {
    if (p.colors.length === 0) {
      if (p.stock <= LOW_STOCK) stock.push({ productId: p.id, name: p.nameHe, variant: "", units: p.stock });
      continue;
    }
    for (const c of p.colors) {
      if (c.sizes.length === 0) {
        if (c.stock <= LOW_STOCK) stock.push({ productId: p.id, name: p.nameHe, variant: c.nameHe, units: c.stock });
        continue;
      }
      for (const s of c.sizes) {
        if (s.stock <= LOW_STOCK) stock.push({ productId: p.id, name: p.nameHe, variant: `${c.nameHe} · ${s.size}`, units: s.stock });
      }
    }
  }
  stock.sort((a, b) => a.units - b.units || a.name.localeCompare(b.name, "he"));

  // Viewed a lot, bought little: among the most viewed, those whose
  // view-to-purchase rate is below the store's
  const storeRate = trackedPurchases / Math.max(1, n(f?.viewed));
  const viewed = viewedRows.map((r) => ({
    productId: r.productId,
    name: r.name ?? "מוצר שנמחק",
    views: n(r.views),
    carts: n(r.carts),
    units: n(r.units),
  }));
  const viewedNotBought = viewed
    .filter((r) => r.views >= 5 && r.units / r.views < Math.max(storeRate, 0.01))
    .slice(0, 10);

  return {
    days,
    from,
    to,
    previous,
    trackingSince: firstEvent?.createdAt ?? null,
    current,
    before,
    traffic: {
      byChannel: visitsByChannel,
      details: sourceDetailRows.map((r) => ({ channel: channelOf(r.source ?? "direct", r.detail) ?? "direct", detail: r.detail ?? "", visits: n(r.visits) })),
      daily,
    },
    funnel: {
      visits: n(f?.visits),
      viewedProduct: n(f?.viewed),
      addedToCart: n(f?.carted),
      startedCheckout: n(f?.checkout),
      purchased: n(f?.purchased),
    },
    byChannel: CHANNELS.map((c) => ({
      channel: c,
      visits: visitsByChannel[c],
      orders: ordersByChannel[c],
      revenue: revenueByChannel[c],
      conversion: visitsByChannel[c] > 0 ? ordersByChannel[c] / visitsByChannel[c] : null,
    })),
    metaAdOrders,
    untrackedOrders: revenueBySourceRows.filter((r) => !r.source).reduce((s, r) => s + n(r.orders), 0),
    manualOrders: revenueBySourceRows.filter((r) => r.source === "manual").reduce((s, r) => s + n(r.orders), 0),
    abandoned: {
      carts: n(abandonedCartRows[0]?.carts),
      cartsAmount: n(abandonedCartRows[0]?.amount),
      reachedCheckout: n(abandonedCartRows[0]?.reachedCheckout),
      checkouts: n(abandonedCheckoutRows[0]?.checkouts),
      checkoutsAmount: n(abandonedCheckoutRows[0]?.amount),
    },
    bestSellers: bestSellerRows.map((r) => ({ productId: r.productId, name: r.name, units: n(r.units), revenue: n(r.revenue) })),
    mostViewed: viewed.slice(0, 10),
    viewedNotBought,
    stock,
    coupons: couponRows.map((r) => ({ code: r.code, uses: n(r.uses), revenue: n(r.revenue) })),
    issues: {
      failedPayments: failedOrders,
      stuckPayments: stuckOrders,
      events: issueRows.map((r) => ({ type: r.type, page: r.kind, message: r.message ?? "", count: n(r.count), last: r.last })),
      speed: slowRows.map((r) => ({ page: r.kind, loads: n(r.loads), p75: r.p75 == null ? null : Math.round(n(r.p75)), slow: n(r.slow) })),
      slowThresholdMs: SLOW_LCP_MS,
    },
    changes: changes.map((c) => ({ id: c.id, kind: c.kind, summary: c.summary, at: c.createdAt })),
  };
}

export type Analytics = Awaited<ReturnType<typeof getAnalytics>>;
