"use client";
import React, { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CHANNEL_LABEL, channelOf } from "@/lib/channel";
import ConfirmModal from "@/components/ConfirmModal";
import OrderEditor from "@/components/OrderEditor";
import { PREORDER_STAGE, preorderEstimate } from "@/lib/preorder";
import { orderItemName, orderItemImage } from "@/lib/orderItem";
import { PAYMENT_METHOD_LABEL } from "@/lib/paymentMethods";
import { notifyTasksChanged } from "@/lib/adminTasksClient";

const STAGE_ICONS: Record<string, React.ReactNode> = {
  preorder: <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  received: <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.88 18.09A5 5 0 0018 9h-1.26A8 8 0 103 16.29"/></svg>,
  packed:   <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>,
  shipped:  <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  cancelled: <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>,
  done:     <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>,
};

const STAGES = [
  { key: PREORDER_STAGE, label: "הזמנות מוקדמות" },
  { key: "received", label: "התקבל" },
  { key: "packed",   label: "ארוז" },
  { key: "shipped",  label: "במשלוח" },
  { key: "done",     label: "בוצע" },
  // Not a stage: orders an admin cancelled (or HFD did), at whatever stage they were
  { key: "cancelled", label: "בוטלו" },
] as const;
type Stage = typeof STAGES[number]["key"];

// A preorder leaves its column through its release button, not "mark as"
const NEXT_STAGE: Record<Stage, Stage | null> = {
  preorder: null,
  received: "packed",
  packed:   "shipped",
  shipped:  "done",
  done:     null,
  cancelled: null,
};

const HFD_BASE = "https://api.hfd.co.il/rest/v2";

function deliveryModeLabel(order: Pick<Order, "deliveryMode" | "pudoPointName" | "codAmount">): string {
  if (order.codAmount != null) return `משלוח עד הבית — מזומן לשליח ₪${order.codAmount}`;
  if (order.deliveryMode === "self") return "איסוף עצמי";
  if (order.deliveryMode === "store") return "קנייה בחנות";
  if (order.deliveryMode === "epost") return `נקודת איסוף${order.pudoPointName ? ` — ${order.pudoPointName}` : ""}`;
  if (order.deliveryMode === "home") return "משלוח עד הבית";
  return "משלוח עד הבית"; // legacy orders with no deliveryMode saved
}

const digitsOnly = (value: string) => value.replace(/\D/g, "");

// Digits plus the separators people type in a phone number, and nothing else.
// Only such a query is compared digit-by-digit against the phone — otherwise
// "zzz999" would strip down to "999" and match every number containing it.
const PHONE_QUERY = /^[\d\s()+.-]+$/;

// Matches a name or e-mail as plain text, and a phone on its digits alone so a
// typed "050-123" still finds a number saved as "0501234567" — and vice versa.
function matchesQuery(order: Order, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (order.customerName.toLowerCase().includes(q)) return true;
  if (order.customerEmail.toLowerCase().includes(q)) return true;
  if (!PHONE_QUERY.test(q)) return false;
  const qDigits = digitsOnly(q);
  return qDigits.length > 0 && digitsOnly(order.customerPhone).includes(qDigits);
}

interface OrderItem {
  id: string;
  productId: string | null;
  preorder: boolean;
  quantity: number;
  size: string;
  color: string | null;
  price: number;
  productName: string;
  productImage: string | null;
  /** null once the product was deleted */
  product: { nameHe: string; image: string; preorder: boolean; preorderDate: string | null; preorderDateTo: string | null } | null;
}

interface Order {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  floor: string | null;
  apartment: string | null;
  city: string;
  deliveryMode: string | null;
  pudoPointName: string | null;
  pudoCodeDestination: string | null;
  subtotal: number;
  delivery: number;
  total: number;
  status: string;
  couponCode: string | null;
  orderStage: Stage;
  shipmentNumber: string | null;
  shipmentRandId: string | null;
  /** Cash the courier collects; set only on cash-on-delivery orders */
  codAmount: number | null;
  starred: boolean;
  createdAt: string;
  /** Where the visit the order was placed in came from (lib/channel.ts) */
  visitSource: string | null;
  visitDetail: string | null;
  /** Entered by an admin in "הזמנה חדשה", with how it was paid and the HFD choice */
  manual: boolean;
  paymentMethod: string | null;
  autoHfd: boolean | null;
  items: OrderItem[];
  /** Exchange requests opened against this order (/admin/exchanges) */
  exchanges?: { id: string; status: string }[];
  /** "ביטול הזמנה / החזר" in the editor (lib/orderCancel) */
  cancelledAt: string | null;
  refundAmount: number | null;
  cancelNote: string | null;
  cancelRestocked: boolean;
}

const EXCHANGE_STATUS_LABEL: Record<string, string> = { open: "פתוחה", done: "הושלמה", cancelled: "בוטלה" };

/** How the order was paid, for the order's details */
function paymentLabel(order: Pick<Order, "manual" | "paymentMethod" | "codAmount">): string {
  if (order.codAmount != null) return "מזומן לשליח";
  if (order.manual) return order.paymentMethod ? PAYMENT_METHOD_LABEL[order.paymentMethod] ?? order.paymentMethod : "—";
  return "אשראי באתר (Hyp)";
}

// useSearchParams (a notepad note's ?order= link) needs a Suspense boundary
export default function AdminOrdersPage() {
  return <Suspense fallback={null}><OrdersPage /></Suspense>;
}

function OrdersPage() {
  const params = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeStage, setActiveStage] = useState<Stage>("received");
  const [query, setQuery] = useState("");
  const [metaAdsOnly, setMetaAdsOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingCollapsed, setPendingCollapsed] = useState(false);
  const [advancing, setAdvancing] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Order | null>(null);
  const [editing, setEditing] = useState<Order | null>(null);
  const [creating, setCreating] = useState(false);
  const [pendingPaid, setPendingPaid] = useState<Order | null>(null);
  const [pendingShip, setPendingShip] = useState<Order | null>(null);
  const [shipping, setShipping] = useState<string | null>(null);
  const [shipError, setShipError] = useState<{ id: string; message: string } | null>(null);
  // Preorders column: ticked orders, the release waiting for confirmation,
  // orders being released right now, and why the last release failed per order
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingRelease, setPendingRelease] = useState<Order[] | null>(null);
  const [releasing, setReleasing] = useState<Set<string>>(new Set());
  const [releaseErrors, setReleaseErrors] = useState<Record<string, string>>({});
  const [releaseSummary, setReleaseSummary] = useState<{ released: number; failed: number } | null>(null);

  const loadOrders = useCallback(() => {
    fetch("/api/orders")
      .then((r) => r.json())
      .then((data) => { setOrders(Array.isArray(data) ? data : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  // ?order=<id> (a link from the notepad): open that order where it is
  const linkedOrder = params.get("order");
  useEffect(() => {
    if (!linkedOrder || loading) return;
    const o = orders.find((x) => x.id === linkedOrder);
    if (!o) return;
    setQuery("");
    setMetaAdsOnly(false);
    if (o.status === "pending") setPendingCollapsed(false);
    else setActiveStage(o.status === "cancelled" ? "cancelled" : o.orderStage);
    setExpandedId(o.id);
    // Only on arriving, not on every later change to the list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedOrder, loading]);

  async function advanceStage(order: Order) {
    const next = NEXT_STAGE[order.orderStage];
    if (!next) return;
    setAdvancing(order.id);
    const res = await fetch(`/api/orders/${order.id}/stage`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: next }),
    });
    if (res.ok) {
      setOrders((prev) =>
        prev.map((o) => o.id === order.id ? { ...o, orderStage: next } : o)
      );
    }
    setAdvancing(null);
  }

  // Flips the star right away and puts it back if the save fails.
  async function toggleStar(order: Order) {
    const starred = !order.starred;
    const setStar = (value: boolean) =>
      setOrders((prev) => prev.map((o) => o.id === order.id ? { ...o, starred: value } : o));
    setStar(starred);
    const res = await fetch(`/api/orders/${order.id}/star`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred }),
    }).catch(() => null);
    if (!res?.ok) setStar(!starred);
  }

  async function markAsPaid(order: Order) {
    setPendingPaid(null);
    setMarkingPaid(order.id);
    const res = await fetch(`/api/orders/${order.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "paid" }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      setOrders((prev) =>
        prev.map((o) => o.id === order.id ? { ...o, status: "paid", ...(data?.orderStage ? { orderStage: data.orderStage } : {}) } : o)
      );
      // A cash-on-delivery approval adds an HFD note
      notifyTasksChanged();
    }
    setMarkingPaid(null);
  }

  // Releases preorders: each opens its HFD shipment, moves to "received" and
  // texts the buyer. Ones that fail stay in the column with their error.
  async function releaseOrders(list: Order[]) {
    setPendingRelease(null);
    setReleaseSummary(null);
    const ids = list.map((o) => o.id);
    setReleasing((prev) => new Set([...prev, ...ids]));
    setReleaseErrors((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });
    const res = await fetch("/api/orders/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    const results: Record<string, { ok: boolean; error?: string; shipmentNumber?: string | null }> =
      data?.results ?? Object.fromEntries(ids.map((id) => [id, { ok: false, error: data?.error ?? "השחרור נכשל — נסו שוב" }]));

    const released = ids.filter((id) => results[id]?.ok);
    setOrders((prev) => prev.map((o) => {
      const r = results[o.id];
      return r?.ok ? { ...o, orderStage: "received", shipmentNumber: r.shipmentNumber ?? o.shipmentNumber } : o;
    }));
    setReleaseErrors((prev) => {
      const next = { ...prev };
      for (const id of ids) if (!results[id]?.ok) next[id] = results[id]?.error ?? "השחרור נכשל";
      return next;
    });
    setSelected((prev) => new Set([...prev].filter((id) => !released.includes(id))));
    setReleasing((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    setReleaseSummary({ released: released.length, failed: ids.length - released.length });
    if (released.length > 0) notifyTasksChanged();
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Retries the HFD shipment of a paid order HFD refused the first time.
  async function sendToHFD(order: Order) {
    setPendingShip(null);
    setShipError(null);
    setShipping(order.id);
    const res = await fetch(`/api/orders/${order.id}/hfd`, { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => ({})) ?? {};
    if (res?.ok) {
      setOrders((prev) => prev.map((o) => o.id === order.id ? { ...o, shipmentNumber: data.shipmentNumber, shipmentRandId: data.shipmentRandId } : o));
    } else {
      setShipError({ id: order.id, message: data.error ?? "השליחה ל-HFD נכשלה" });
    }
    setShipping(null);
  }

  async function deleteOrder(order: Order) {
    const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" }).catch(() => null);
    setPendingDelete(null);
    if (!res?.ok) {
      const data = res ? await res.json().catch(() => ({})) : {};
      window.alert(data.error ?? "מחיקת ההזמנה נכשלה");
      return;
    }
    setOrders((prev) => prev.filter((o) => o.id !== order.id));
  }

  const searching = query.trim().length > 0;
  const isMetaAd = (o: Order) => channelOf(o.visitSource, o.visitDetail) === "meta_paid";
  const metaAdCount = orders.filter((o) => o.status === "paid" && isMetaAd(o)).length;
  // The Meta-ads filter narrows the list the same way a search does
  const filtering = searching || metaAdsOnly;
  const matching = orders.filter((o) => (!searching || matchesQuery(o, query)) && (!metaAdsOnly || isMetaAd(o)));

  const pendingOrders = matching.filter((o) => o.status === "pending");
  const byStage = (stage: Stage) => stage === "cancelled"
    ? matching.filter((o) => o.status === "cancelled")
    : matching.filter((o) => o.status === "paid" && o.orderStage === stage);

  const stageCount = (stage: Stage) => byStage(stage).length;
  const visible = byStage(activeStage);
  const preorderTab = activeStage === PREORDER_STAGE;
  // Only what is on screen can be released — a search hides the rest
  const selectedVisible = preorderTab ? visible.filter((o) => selected.has(o.id)) : [];
  const allVisibleSelected = preorderTab && visible.length > 0 && selectedVisible.length === visible.length;
  const columnCount = preorderTab ? 11 : 10;

  // A search hits across every stage, so an empty active tab is not an empty
  // search — point at the tabs that did match instead.
  const otherStageMatches = STAGES
    .filter((s) => s.key !== activeStage && stageCount(s.key) > 0)
    .map((s) => ({ ...s, count: stageCount(s.key) }));

  if (loading) return (
    <p className="text-center py-20" style={{ color: "var(--text-muted)" }}>טוען...</p>
  );

  return (
    <>
    {pendingPaid && (
      <ConfirmModal
        message={pendingPaid.deliveryMode === "store"
          ? `לאשר את הקנייה בחנות של ${pendingPaid.customerName} (₪${pendingPaid.total})? ההזמנה תעבור ישירות להזמנות שבוצעו, המלאי יעודכן ויישלח ללקוח SMS עם פירוט הרכישה. לא ייפתח משלוח ב-HFD.`
          : pendingPaid.manual && pendingPaid.codAmount == null
          ? `לאשר את ההזמנה הידנית של ${pendingPaid.customerName} (₪${pendingPaid.total}, ${paymentLabel(pendingPaid)})? המלאי יעודכן ויישלח ללקוח SMS אישור עם הפריטים${pendingPaid.orderStage === PREORDER_STAGE ? ". זו הזמנה מוקדמת — המשלוח ייפתח בשחרור." : pendingPaid.autoHfd ? " וייפתח משלוח ב-HFD." : ". לא ייפתח משלוח ב-HFD."}`
          : pendingPaid.codAmount != null
          ? `לאשר את ההזמנה של ${pendingPaid.customerName} בתשלום מזומן לשליח (₪${pendingPaid.codAmount})? יישלח ללקוח SMS עם פרטי ההזמנה והסכום לתשלום, והמלאי יעודכן. לא ייפתח משלוח ב-HFD — יש לפתוח אותו ידנית.`
          : pendingPaid.orderStage === PREORDER_STAGE
          ? `לאשר שהתשלום של ${pendingPaid.customerName} (₪${pendingPaid.total}) התקבל ב-Hyp? זו הזמנה מוקדמת: יישלח SMS ללקוח, המלאי יעודכן וההזמנה תעבור להזמנות המוקדמות, בלי משלוח ב-HFD עד השחרור.`
          : `לאשר שהתשלום של ${pendingPaid.customerName} (₪${pendingPaid.total}) התקבל ב-Hyp? יישלח SMS ללקוח, המלאי יעודכן ויפתח משלוח ב-HFD.`}
        confirmLabel={pendingPaid.codAmount != null || pendingPaid.deliveryMode === "store" || pendingPaid.manual ? "אשר הזמנה" : "אשר תשלום"}
        danger={false}
        onConfirm={() => markAsPaid(pendingPaid)}
        onCancel={() => setPendingPaid(null)}
      />
    )}
    {pendingShip && (
      <ConfirmModal
        message={`לשלוח את ההזמנה של ${pendingShip.customerName} ל-HFD?`}
        confirmLabel="שלח ל-HFD"
        danger={false}
        onConfirm={() => sendToHFD(pendingShip)}
        onCancel={() => setPendingShip(null)}
      />
    )}
    {pendingRelease && (
      <ConfirmModal
        message={pendingRelease.length === 1
          ? `לשחרר את ההזמנה המוקדמת של ${pendingRelease[0].customerName}? ${pendingRelease[0].deliveryMode === "self" || pendingRelease[0].deliveryMode === "store" || pendingRelease[0].codAmount != null ? "ההזמנה תעבור ל״התקבל״ ותישלח ללקוח הודעת SMS." : "ייפתח משלוח ב-HFD, ההזמנה תעבור ל״התקבל״ ותישלח ללקוח הודעת SMS."}`
          : `לשחרר ${pendingRelease.length} הזמנות מוקדמות? לכל הזמנה ייפתח משלוח ב-HFD (חוץ מאיסוף עצמי), היא תעבור ל״התקבל״ ותישלח ללקוח הודעת SMS.`}
        confirmLabel={pendingRelease.length === 1 ? "שחרר הזמנה" : `שחרר ${pendingRelease.length} הזמנות`}
        danger={false}
        onConfirm={() => releaseOrders(pendingRelease)}
        onCancel={() => setPendingRelease(null)}
      />
    )}
    {creating && (
      <OrderEditor
        order={null}
        onClose={() => setCreating(false)}
        onSaved={(saved) => {
          const created = saved as unknown as Order;
          setOrders((prev) => [created, ...prev]);
          setCreating(false);
          // Show it where it landed: its stage's tab, opened; a pending one sits in the list above
          setQuery("");
          setMetaAdsOnly(false);
          if (created.status === "paid") { setActiveStage(created.orderStage); setExpandedId(created.id); }
          else setPendingCollapsed(false);
        }}
      />
    )}
    {editing && (
      <OrderEditor
        order={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setOrders((prev) => prev.map((o) => (o.id === saved.id ? { ...o, ...(saved as unknown as Order) } : o)));
          // Just cancelled: show it where it went
          if (saved.status === "cancelled" && editing.status !== "cancelled") {
            setActiveStage("cancelled");
            setExpandedId(saved.id);
            setPendingCollapsed(true);
          }
          setEditing(null);
        }}
      />
    )}
    {pendingDelete && (
      <ConfirmModal
        message={`למחוק את ההזמנה של ${pendingDelete.customerName}?`}
        confirmLabel="מחק"
        danger
        onConfirm={() => deleteOrder(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
    )}
    <div className="flex flex-col h-full" style={{ minHeight: "calc(100vh - 80px)" }}>

      {/* A new order entered by hand */}
      <div className="flex justify-start mb-3">
        <button
          onClick={() => setCreating(true)}
          className="px-4 py-2.5 rounded-xl text-sm font-bold transition-opacity hover:opacity-80"
          style={{ background: "var(--text)", color: "var(--cream)" }}
        >
          + הזמנה חדשה
        </button>
      </div>

      {/* Search — name, phone or e-mail, across every stage */}
      <div className="relative mb-4">
        <span
          className="absolute top-1/2 -translate-y-1/2 right-4 pointer-events-none"
          style={{ color: "var(--text-muted)" }}
        >
          <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </span>
        <input
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setExpandedId(null); }}
          placeholder="חיפוש לפי שם, טלפון או אימייל"
          className="w-full pr-11 pl-11 py-3 rounded-2xl border text-right text-sm outline-none"
          style={{ background: "var(--cream-dark)", borderColor: "var(--border)", color: "var(--text)" }}
        />
        {searching && (
          <button
            onClick={() => { setQuery(""); setExpandedId(null); }}
            className="absolute top-1/2 -translate-y-1/2 left-3 p-1 rounded-full transition-opacity hover:opacity-70"
            style={{ color: "var(--text-muted)" }}
            title="נקה חיפוש"
          >
            <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        )}
      </div>

      {/* Orders that came from a Meta ad */}
      <div className="flex items-center gap-2 flex-wrap mb-4 -mt-1">
        <button
          onClick={() => { setMetaAdsOnly((v) => !v); setExpandedId(null); }}
          aria-pressed={metaAdsOnly}
          className="px-3 py-1.5 rounded-lg text-xs font-bold border transition-opacity hover:opacity-80"
          style={metaAdsOnly
            ? { background: "var(--text)", color: "var(--cream)", borderColor: "var(--text)" }
            : { borderColor: "var(--border)", color: "var(--text)" }}
        >
          {metaAdsOnly ? "✓ " : ""}רק הזמנות ממודעות מטא ({metaAdCount} ששולמו)
        </button>
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
          לפי הקישור שממנו הלקוח הגיע. נמדד מ-10.12.2026; להזמנות קודמות אין מקור.
        </span>
      </div>

      {filtering && matching.length === 0 && (
        <div className="flex-1 flex flex-col items-center justify-center py-20 gap-2">
          <p style={{ color: "var(--text-muted)" }}>
            {searching
              ? <>לא נמצאו הזמנות עבור &quot;{query.trim()}&quot;{metaAdsOnly ? " ממודעות מטא" : ""}</>
              : "אין עדיין הזמנות שהגיעו ממודעות מטא"}
          </p>
        </div>
      )}

      {/* Pending orders — awaiting payment confirmation */}
      {pendingOrders.length > 0 && (
        <div className="mb-5 rounded-2xl border overflow-hidden" style={{ borderColor: "#f59e0b", background: "#fffbeb" }}>
          <button
            onClick={() => setPendingCollapsed((c) => !c)}
            className="w-full px-4 py-3 border-b flex items-center justify-between transition-opacity hover:opacity-70"
            style={{ borderColor: "#f59e0b" }}
          >
            <div className="flex items-center gap-3">
              <span className="text-xs" style={{ color: "#92400e" }}>{pendingCollapsed ? "הצג" : "הסתר"}</span>
              <span className="text-xs font-medium" style={{ color: "#92400e" }}>סמן כשולם רק אחרי שווידאת את החיוב ב-Hyp — זה יפתח משלוח ויעדכן מלאי</span>
            </div>
            <span className="font-bold text-sm flex items-center gap-1.5" style={{ color: "#92400e" }}>
              <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              {pendingOrders.length} הזמנות ממתינות לאישור תשלום{filtering ? " (מסונן)" : ""}
            </span>
          </button>
          {!pendingCollapsed && (
          <div className="flex flex-col divide-y" style={{ borderColor: "#fde68a" }}>
            {pendingOrders.map((order) => (
              <div key={order.id} className="flex items-center gap-3 px-4 py-3">
                <button
                  onClick={() => setPendingPaid(order)}
                  disabled={markingPaid === order.id}
                  className="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-bold transition-opacity disabled:opacity-50"
                  style={{ background: "var(--text)", color: "var(--cream)" }}
                >
                  {markingPaid === order.id ? "..." : (
                    <span className="flex items-center gap-1">
                      <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                      {order.codAmount != null || order.deliveryMode === "store" || order.manual ? "אשר" : "שולם"}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setEditing(order)}
                  className="flex-shrink-0 px-2 py-2 rounded-xl text-xs font-bold transition-opacity hover:opacity-70"
                  style={{ color: "var(--text)" }}
                  title="ערוך הזמנה"
                  aria-label={`ערוך את ההזמנה של ${order.customerName}`}
                >
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z"/></svg>
                </button>
                <button
                  onClick={() => setPendingDelete(order)}
                  className="flex-shrink-0 px-2 py-2 rounded-xl text-xs font-bold transition-opacity hover:opacity-70"
                  style={{ color: "var(--maroon)" }}
                  title="מחק הזמנה"
                >
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                </button>
                <div className="flex-1 text-right min-w-0">
                  <p className="font-bold text-sm truncate" style={{ color: "var(--text)" }}>
                    {order.customerName}
                    {order.codAmount != null && <CodBadge amount={order.codAmount} />}
                    {order.deliveryMode === "store" && <StoreBadge />}
                    {order.manual && <ManualBadge />}
                  </p>
                  <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                    {order.items.map((i) => `${orderItemName(i)} ×${i.quantity}`).join(" · ")}
                  </p>
                  <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                    <a href={`tel:${order.customerPhone}`} className="underline hover:opacity-70" style={{ color: "var(--text)" }}>
                      {order.customerPhone}
                    </a>
                    {/* A manual order may have no e-mail */}
                    {order.customerEmail && (
                      <>
                        <span className="mx-1">·</span>
                        <a href={`mailto:${order.customerEmail}`} className="underline hover:opacity-70" style={{ color: "var(--text)" }}>
                          {order.customerEmail}
                        </a>
                      </>
                    )}
                  </p>
                </div>
                <div className="text-left flex-shrink-0">
                  <p className="font-extrabold text-sm" style={{ color: "var(--text)" }}>₪{order.total}</p>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {new Date(order.createdAt).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" })}
                  </p>
                </div>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      {/* Stage tab bar */}
      {!(filtering && matching.length === 0) && (
      <>
      <div
        className="flex rounded-2xl border overflow-hidden mb-5 text-sm"
        style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}
      >
        {STAGES.map(({ key, label }) => {
          const count = stageCount(key);
          const active = activeStage === key;
          return (
            <button
              key={key}
              onClick={() => { setActiveStage(key); setExpandedId(null); setReleaseSummary(null); }}
              className="flex-1 flex flex-col items-center gap-0.5 py-3 transition-all relative"
              style={{
                background: active ? "var(--text)" : "transparent",
                color: active ? "var(--cream)" : count > 0 ? "var(--text)" : "var(--text-muted)",
                fontWeight: active ? 700 : 400,
              }}
            >
              <span>{STAGE_ICONS[key]}</span>
              <span className="text-xs leading-tight">{label}</span>
              {count > 0 && (
                <span
                  className="absolute top-1.5 right-1.5 text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center"
                  style={{
                    background: active ? "var(--cream)" : "var(--maroon)",
                    color: active ? "var(--text)" : "white",
                  }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Where the rest of the matches are. This has to show even when the
          current tab has hits of its own: the per-tab badges quietly switch to
          search-scoped counts while a query is active, which reads exactly like
          the ordinary stage counts, so on its own it tells no one that there
          are more matches a tab away. */}
      {filtering && otherStageMatches.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap mb-5 -mt-2">
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            {visible.length > 0 ? "תוצאות נוספות ב:" : "יש תוצאות ב:"}
          </span>
          {otherStageMatches.map(({ key, label, count }) => (
            <button
              key={key}
              onClick={() => { setActiveStage(key); setExpandedId(null); setReleaseSummary(null); }}
              className="px-3 py-1.5 rounded-lg text-xs font-bold border transition-opacity hover:opacity-70"
              style={{ borderColor: "var(--border)", color: "var(--text)" }}
            >
              {count} ב{label}
            </button>
          ))}
        </div>
      )}

      {/* Preorders: bulk release and the outcome of the last release */}
      {preorderTab && (releaseSummary || selectedVisible.length > 0) && (
        <div className="flex items-center justify-between gap-3 flex-wrap mb-4 px-4 py-3 rounded-2xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
          {selectedVisible.length > 0 ? (
            <button
              onClick={() => setPendingRelease(selectedVisible)}
              disabled={selectedVisible.some((o) => releasing.has(o.id))}
              className="px-4 py-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-80 disabled:opacity-50"
              style={{ background: "var(--text)", color: "var(--cream)" }}
            >
              שחרור הזמנות נבחרות ({selectedVisible.length})
            </button>
          ) : <span />}
          {releaseSummary && (
            <p role="status" className="text-sm font-medium" style={{ color: releaseSummary.failed > 0 ? "var(--maroon)" : "var(--green)" }}>
              {releaseSummary.released > 0 && `שוחררו ${releaseSummary.released} ${releaseSummary.released === 1 ? "הזמנה" : "הזמנות"} ועברו ל״התקבל״. `}
              {releaseSummary.failed > 0 && `${releaseSummary.failed} לא שוחררו — השגיאה מופיעה בשורת ההזמנה.`}
            </p>
          )}
        </div>
      )}

      {/* Order table */}
      {visible.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-20 gap-3">
          <span style={{ opacity: 0.3 }}>{STAGE_ICONS[activeStage]}</span>
          <p style={{ color: "var(--text-muted)" }}>
            {filtering
              ? `אין תוצאות ב${STAGES.find((s) => s.key === activeStage)?.label}`
              : `אין הזמנות ב${STAGES.find((s) => s.key === activeStage)?.label}`}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--cream-dark)" }}>
                  {preorderTab && (
                    <th className="pr-4 pl-1 py-3">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(visible.map((o) => o.id)))}
                        aria-label="סמן את כל ההזמנות המוקדמות"
                        className="w-4 h-4 cursor-pointer align-middle"
                      />
                    </th>
                  )}
                  {["#", "", "לקוח", "טלפון", "אימייל", "משלוח", "סכום", "מקור", "תאריך", ""].map((h, i) => (
                    <th key={i} className="px-4 py-3 font-medium whitespace-nowrap" style={{ color: "var(--text-muted)" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((order) => {
                  const isExpanded = expandedId === order.id;
                  // A cancelled order moves nowhere from its tab
                  const next = order.status === "cancelled" ? null : NEXT_STAGE[order.orderStage];
                  const nextLabel = next ? STAGES.find((s) => s.key === next)?.label : null;
                  return (
                    <React.Fragment key={order.id}>
                      <tr
                        className="cursor-pointer hover:opacity-80"
                        style={{ borderBottom: "1px solid var(--border)" }}
                        onClick={() => setExpandedId(isExpanded ? null : order.id)}
                      >
                        {preorderTab && (
                          <td className="pr-4 pl-1 py-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selected.has(order.id)}
                              onChange={() => toggleSelected(order.id)}
                              aria-label={`סמן את ההזמנה של ${order.customerName}`}
                              className="w-4 h-4 cursor-pointer align-middle"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3 font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                          {order.id.slice(-6).toUpperCase()}
                        </td>
                        <td className="px-1 py-3" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => toggleStar(order)}
                            className="p-1 rounded-md transition-opacity hover:opacity-70"
                            style={{ color: order.starred ? "#f59e0b" : "var(--text-muted)" }}
                            title={order.starred ? "הסר כוכב" : "סמן בכוכב"}
                            aria-label={order.starred ? "הסר כוכב" : "סמן בכוכב"}
                            aria-pressed={order.starred}
                          >
                            <svg width="18" height="18" fill={order.starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                          </button>
                        </td>
                        <td className="px-4 py-3 font-medium whitespace-nowrap" style={{ color: "var(--text)" }}>{order.customerName}</td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <a href={`tel:${order.customerPhone}`} className="underline hover:opacity-70" style={{ color: "var(--text)" }}>
                            {order.customerPhone}
                          </a>
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {order.customerEmail ? (
                            <a href={`mailto:${order.customerEmail}`} className="underline hover:opacity-70" style={{ color: "var(--text)" }}>
                              {order.customerEmail}
                            </a>
                          ) : <span style={{ color: "var(--text-muted)" }}>—</span>}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                          {deliveryModeLabel(order)}
                        </td>
                        <td className="px-4 py-3 font-bold whitespace-nowrap" style={{ color: "var(--text)" }}>
                          {order.status === "cancelled" ? (
                            <>
                              <span className="line-through font-normal" style={{ color: "var(--text-muted)" }}>₪{order.total}</span>
                              <span className="block text-xs" style={{ color: "var(--maroon)" }}>
                                {order.refundAmount != null ? `זוכה ₪${order.refundAmount}` : "בוטלה"}
                              </span>
                            </>
                          ) : `₪${order.total}`}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <SourceBadge order={order} />
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                          {new Date(order.createdAt).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" })}
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          {order.orderStage === PREORDER_STAGE && order.status !== "cancelled" && (
                            <div className="flex flex-col items-start gap-1">
                              <button
                                onClick={() => setPendingRelease([order])}
                                disabled={releasing.has(order.id)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold transition-opacity disabled:opacity-50 whitespace-nowrap"
                                style={{ background: "var(--text)", color: "var(--cream)" }}
                              >
                                {releasing.has(order.id) ? "משחרר..." : "שחרור הזמנה"}
                              </button>
                              {releaseErrors[order.id] && (
                                <p role="alert" className="text-xs max-w-[220px] whitespace-normal" style={{ color: "var(--maroon)" }}>{releaseErrors[order.id]}</p>
                              )}
                            </div>
                          )}
                          {next && (
                            <button
                              onClick={() => advanceStage(order)}
                              disabled={advancing === order.id}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold transition-opacity disabled:opacity-50 whitespace-nowrap"
                              style={{ background: "var(--text)", color: "var(--cream)" }}
                            >
                              {advancing === order.id ? "..." : `סמן כ${nextLabel}`}
                            </button>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--cream)" }}>
                          <td colSpan={columnCount} className="px-4 py-4 text-right">
                            <div className="flex flex-col gap-3 max-w-xl mr-0 ml-auto">
                              {/* Cancelled: when, what was refunded, and the stock */}
                              {order.status === "cancelled" && (
                                <div className="text-xs px-3 py-2 rounded-xl border flex flex-col gap-0.5" style={{ borderColor: "var(--maroon)", background: "#fdf2f2", color: "var(--maroon)" }}>
                                  <p className="font-bold text-sm">
                                    ההזמנה בוטלה{order.cancelledAt ? ` ב-${new Date(order.cancelledAt).toLocaleDateString("he-IL")}` : ""}
                                    {order.refundAmount != null ? ` · זוכה ₪${order.refundAmount} מתוך ₪${order.total}` : " דרך HFD"}
                                  </p>
                                  {order.cancelledAt && <p>{order.cancelRestocked ? "הפריטים הוחזרו למלאי" : "הפריטים לא הוחזרו למלאי"}</p>}
                                  {order.cancelNote && <p>הערה: {order.cancelNote}</p>}
                                </div>
                              )}
                              {/* Where the customer came from */}
                              <p className="text-xs flex items-center gap-2 flex-wrap" style={{ color: "var(--text-muted)" }}>
                                <span className="font-bold" style={{ color: "var(--text)" }}>מקור ההזמנה:</span>
                                <SourceBadge order={order} />
                                {order.manual
                                  ? "הוזנה ידנית בלוח הבקרה"
                                  : channelOf(order.visitSource, order.visitDetail) == null
                                  ? "לא ידוע: ההזמנה קדמה למדידת המקור (10.12.2026)"
                                  : order.visitDetail && <span>תיוג הקישור: <span dir="ltr">{order.visitDetail}</span></span>}
                              </p>
                              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                <span className="font-bold" style={{ color: "var(--text)" }}>אמצעי תשלום:</span> {paymentLabel(order)}
                              </p>
                              {/* Coupon */}
                              {order.couponCode && (
                                <p className="text-xs font-bold flex items-center gap-1.5" style={{ color: "var(--green)" }}>
                                  קוד קופון: <span className="font-mono">{order.couponCode}</span>
                                  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
                                </p>
                              )}
                              {/* Delivery details */}
                              <div style={{ color: "var(--text-muted)" }}>
                                <p className="font-bold mb-0.5" style={{ color: "var(--text)" }}>
                                  {deliveryModeLabel(order)}
                                </p>
                                {order.deliveryMode !== "self" && order.deliveryMode !== "store" && (
                                  <p className="text-sm">
                                    {order.address}
                                    {order.floor ? `, קומה ${order.floor}` : ""}
                                    {order.apartment ? `, דירה ${order.apartment}` : ""}
                                    {`, ${order.city}`}
                                  </p>
                                )}
                                {order.shipmentNumber && (
                                  <p className="text-xs mt-1 font-mono" style={{ color: "var(--green)" }}>
                                    מספר משלוח: {order.shipmentNumber}
                                  </p>
                                )}
                              </div>

                              {/* Items */}
                              <div className="border rounded-xl overflow-hidden" style={{ borderColor: "var(--border)" }}>
                                {order.items.map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2 border-b last:border-0 text-xs"
                                    style={{ borderColor: "var(--border)" }}
                                  >
                                    <span className="flex-shrink-0" style={{ color: "var(--text-muted)" }}>₪{item.price * item.quantity}</span>
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      <span className="text-right min-w-0" style={{ color: "var(--text)" }}>
                                        {orderItemName(item)} ×{item.quantity}
                                        {item.color ? ` · ${item.color}` : ""}{item.size ? ` / מידה ${item.size}` : ""}
                                        {!item.product && <span className="block text-[10px]" style={{ color: "var(--text-muted)" }}>המוצר נמחק מהאתר</span>}
                                        {item.preorder && item.product && preorderEstimate(item.product) && (
                                          <span className="block text-[10px]" style={{ color: "#1F3A5F" }}>צפי הגעה משוער: <span dir="ltr">{preorderEstimate(item.product)}</span></span>
                                        )}
                                      </span>
                                      {orderItemImage(item) ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={orderItemImage(item)!} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" loading="lazy" />
                                      ) : (
                                        <span className="w-10 h-10 rounded-lg flex-shrink-0" style={{ background: "var(--cream-dark)" }} />
                                      )}
                                    </span>
                                  </div>
                                ))}
                                <div className="flex justify-between px-3 py-2 font-extrabold text-xs" style={{ background: "var(--cream-dark)", color: "var(--text)" }}>
                                  <span>₪{order.total}</span>
                                  <span>סה&quot;כ{order.delivery === 0 ? " (ללא משלוח)" : ""}</span>
                                </div>
                              </div>

                              {/* HFD label */}
                              {order.shipmentNumber && (
                                <a
                                  href={`${HFD_BASE}/shipments/${order.shipmentNumber}/label`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl border font-medium transition-opacity hover:opacity-70"
                                  style={{ borderColor: "var(--border)", color: "var(--text)" }}
                                >
                                  <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                                  הדפס תווית HFD
                                </a>
                              )}

                              {/* Cash on delivery: the admin opens the shipment in HFD */}
                              {order.codAmount != null && !order.shipmentNumber && order.status !== "cancelled" && (
                                <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "#fffbeb", color: "#92400e", border: "1px solid #f59e0b" }}>
                                  הזמנה במזומן לשליח — יש לפתוח את המשלוח ידנית ב-HFD עם גביית מזומן של ₪{order.codAmount}.
                                </p>
                              )}

                              {/* Retry HFD: a shipment HFD refused (preorders ship on release, cash on delivery by hand) */}
                              {order.status !== "cancelled" && order.deliveryMode !== "self" && order.deliveryMode !== "store" && !order.shipmentNumber && order.orderStage !== PREORDER_STAGE && order.codAmount == null && (
                                <div className="flex flex-col gap-1">
                                  <button
                                    onClick={() => setPendingShip(order)}
                                    disabled={shipping === order.id}
                                    className="w-full py-2.5 rounded-xl text-sm font-bold transition-opacity hover:opacity-80 disabled:opacity-50"
                                    style={{ background: "var(--text)", color: "var(--cream)" }}
                                  >
                                    {shipping === order.id ? "שולח..." : "שלח ל-HFD"}
                                  </button>
                                  {shipError?.id === order.id && (
                                    <p role="alert" className="text-xs" style={{ color: "var(--maroon)" }}>{shipError.message}</p>
                                  )}
                                </div>
                              )}

                              {/* Edit */}
                              <button
                                onClick={() => setEditing(order)}
                                className="w-full py-2.5 rounded-xl text-sm font-bold border transition-opacity hover:opacity-70"
                                style={{ borderColor: "var(--text)", color: "var(--text)", background: "transparent" }}
                              >
                                ערוך הזמנה
                              </button>

                              {/* Exchanges — kept apart from orders, on their own page */}
                              {(order.exchanges ?? []).length > 0 && (
                                <div className="text-xs px-3 py-2 rounded-xl border" style={{ borderColor: "var(--border)", color: "var(--text)" }}>
                                  {(order.exchanges ?? []).map((ex) => (
                                    <a key={ex.id} href="/admin/exchanges" className="block underline hover:opacity-70">
                                      קריאת החלפה #{ex.id.slice(-6).toUpperCase()} — {EXCHANGE_STATUS_LABEL[ex.status] ?? ex.status}
                                    </a>
                                  ))}
                                </div>
                              )}
                              {order.status !== "cancelled" && <a
                                href={`/admin/exchanges?order=${order.id}`}
                                className="w-full py-2.5 rounded-xl text-sm font-bold border text-center transition-opacity hover:opacity-70"
                                style={{ borderColor: "var(--text)", color: "var(--text)", background: "transparent" }}
                              >
                                פתח קריאת החלפה
                              </a>}

                              {/* Delete */}
                              <button
                                onClick={() => setPendingDelete(order)}
                                className="w-full py-2.5 rounded-xl text-sm font-bold border transition-opacity hover:opacity-70"
                                style={{ borderColor: "var(--maroon)", color: "var(--maroon)", background: "transparent" }}
                              >
                                מחק הזמנה
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}
    </div>
    </>
  );
}

/** Marks a cash-on-delivery order and what the courier collects. */
function CodBadge({ amount }: { amount: number }) {
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold mr-2 align-middle" style={{ background: "#fef3c7", color: "#92400e" }}>
      מזומן לשליח ₪{amount}
    </span>
  );
}

/** Marks a sale made in the studio. */
function StoreBadge() {
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold mr-2 align-middle" style={{ background: "#dcfce7", color: "#166534" }}>
      קנייה בחנות
    </span>
  );
}

/** Marks an order an admin entered by hand. */
function ManualBadge() {
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold mr-2 align-middle" style={{ background: "#ede9fe", color: "#5b21b6" }}>
      הזמנה ידנית
    </span>
  );
}

/** Where the order came from; Meta ads stand out, orders from before tracking show a dash. */
function SourceBadge({ order }: { order: Pick<Order, "visitSource" | "visitDetail" | "manual"> }) {
  if (order.manual) {
    return <span className="text-xs px-2 py-0.5 rounded-full font-bold" style={{ background: "#ede9fe", color: "#5b21b6" }}>הזמנה ידנית</span>;
  }
  const channel = channelOf(order.visitSource, order.visitDetail);
  if (!channel) return <span className="text-xs" style={{ color: "var(--text-muted)" }} title="ההזמנה קדמה למדידת המקור">—</span>;
  const ad = channel === "meta_paid";
  return (
    <span
      className="text-xs px-2 py-0.5 rounded-full font-bold"
      style={ad ? { background: "#0B57D0", color: "#fff" } : { background: "var(--cream)", color: "var(--text-muted)" }}
      title={order.visitDetail || undefined}
    >
      {CHANNEL_LABEL[channel]}
    </span>
  );
}
