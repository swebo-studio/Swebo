import { prisma } from "@/lib/db";
import Link from "next/link";
import RecentOrdersTable from "@/components/RecentOrdersTable";
import LowStockPanel from "@/components/LowStockPanel";
import DashboardKpis from "@/components/DashboardKpis";
import { earningsByMonth, monthKey, shippingByMonth } from "@/lib/shippingRevenue";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const [orders, products, openExchanges] = await Promise.all([
    prisma.order.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.product.findMany({
      include: { colors: { include: { sizes: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }] } } } },
    }),
    // Exchanges are their own category, apart from the order and sales figures
    prisma.exchange.count({ where: { status: "open" } }),
  ]);

  const paidOrders = orders.filter((o) => o.status === "paid");
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const paidLast30 = paidOrders.filter((o) => o.createdAt >= cutoff);
  const allTime = {
    revenue: paidOrders.reduce((s, o) => s + o.total, 0),
    paidCount: paidOrders.length,
  };
  const last30 = {
    revenue: paidLast30.reduce((s, o) => s + o.total, 0),
    paidCount: paidLast30.length,
  };
  const pendingOrders = orders.filter((o) => o.status === "pending").length;
  const shipping = shippingByMonth(orders);
  const earnings = earningsByMonth(orders);
  const currentMonth = monthKey(new Date());

  // Build per-size low-stock report for active products only.
  // Sizes arrive in the order the shop set them, so keep that order.
  type LowStockEntry = { id: string; nameHe: string; lines: string[] };
  const lowStock: LowStockEntry[] = [];
  for (const p of products) {
    if (!p.active) continue;
    const lines: string[] = [];
    if (p.colors.length > 0) {
      for (const color of p.colors) {
        if (color.sizes.length > 0) {
          const low = color.sizes.filter((s) => s.stock <= 3);
          if (low.length > 0) {
            const parts = low.map((s) => `${s.size} ×${s.stock}`).join(", ");
            lines.push(`${color.nameHe}: ${parts}`);
          }
        } else if (color.stock <= 3) {
          lines.push(`${color.nameHe}: ${color.stock} יח׳`);
        }
      }
    } else if (p.stock <= 3) {
      lines.push(`${p.stock} יחידות`);
    }
    if (lines.length > 0) lowStock.push({ id: p.id, nameHe: p.nameHe, lines });
  }

  const toProcess = paidOrders.filter((o) => (o as { orderStage?: string }).orderStage !== "done").length;

  const recentOrders = orders.slice(0, 8);

  return (
    <div>
      <h1 className="text-2xl font-extrabold mb-8" style={{ color: "var(--text)" }}>
        לוח בקרה
      </h1>

      {/* Order pipeline CTA */}
      <Link
        href="/admin/orders"
        className="flex items-center justify-between p-5 rounded-2xl border mb-6 transition-opacity hover:opacity-80"
        style={{ background: "var(--text)", borderColor: "var(--text)", color: "var(--cream)" }}
      >
        <div className="flex items-center gap-2 text-sm font-medium opacity-80">
          {toProcess > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-extrabold" style={{ background: "var(--cream)", color: "var(--text)" }}>
              {toProcess}
            </span>
          )}
          <span>{toProcess > 0 ? "הזמנות ממתינות לטיפול" : "כל ההזמנות טופלו"}</span>
        </div>
        <div className="text-right">
          <p className="font-extrabold text-lg">ניהול הזמנות</p>
          <p className="text-sm opacity-70">התקבל · ארוז · במשלוח · בוצע</p>
        </div>
      </Link>

      {/* Exchange requests — not orders, never in the sales figures */}
      <Link
        href="/admin/exchanges"
        className="flex items-center justify-between p-4 rounded-2xl border mb-6 transition-opacity hover:opacity-80"
        style={{ borderColor: "var(--border)", background: "var(--cream-dark)", color: "var(--text)" }}
      >
        <div className="flex items-center gap-2 text-sm font-medium">
          {openExchanges > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-extrabold" style={{ background: "var(--text)", color: "var(--cream)" }}>
              {openExchanges}
            </span>
          )}
          <span style={{ color: "var(--text-muted)" }}>{openExchanges > 0 ? "קריאות פתוחות" : "אין קריאות פתוחות"}</span>
        </div>
        <p className="font-extrabold">קריאות החלפה</p>
      </Link>

      {/* KPI cards */}
      <DashboardKpis
        allTime={allTime}
        last30={last30}
        pendingOrders={pendingOrders}
        activeProducts={products.filter((p) => p.active).length}
        shipping={shipping}
        earnings={earnings}
        currentMonth={currentMonth}
      />

      {/* Low stock warning */}
      <LowStockPanel items={lowStock} />

      <RecentOrdersTable initial={recentOrders.map((o) => ({
        id: o.id,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        customerEmail: o.customerEmail,
        city: o.city,
        total: o.total,
        status: o.status,
        createdAt: o.createdAt.toISOString(),
        deliveryMode: o.deliveryMode ?? null,
        pudoPointName: o.pudoPointName ?? null,
        address: o.address,
      }))} />
    </div>
  );
}
