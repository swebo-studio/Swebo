"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DELETED_PRODUCT_NAME, snapshotImage } from "@/lib/orderItem";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from "@/lib/paymentMethods";
import { notifyTasksChanged } from "@/lib/adminTasksClient";

/**
 * The admin's edit of a placed order: customer, delivery, and every line.
 * Saves through PATCH /api/orders/[id] (lib/orderEdit), which moves stock for
 * a paid order and recomputes the totals. Cash on delivery and in-store
 * purchase live here only — checkout never offers them.
 *
 * With no order it creates one by hand ("הזמנה חדשה", POST /api/admin/orders):
 * the same fields plus how it was paid, whether HFD ships it, and its status.
 * A manual order keeps its payment method and HFD choice editable here.
 *
 * At the bottom, "ביטול הזמנה / החזר" cancels the order at any stage and records
 * the refund the admin made by hand (POST /api/orders/[id]/refund,
 * lib/orderCancel). No HFD and no SMS.
 */

interface EditableItem {
  id: string;
  productId: string | null;
  productName: string;
  quantity: number;
  size: string;
  color: string | null;
  price: number;
  /** The photo saved with the line, or the live product's */
  productImage?: string | null;
  product?: { image?: string | null } | null;
}

export interface EditableOrder {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  floor: string | null;
  apartment: string | null;
  city: string;
  deliveryMode: string | null;
  pudoCodeDestination: string | null;
  pudoPointName: string | null;
  subtotal: number;
  delivery: number;
  total: number;
  status: string;
  shipmentNumber: string | null;
  /** Cash the courier collects; null unless the order is cash on delivery */
  codAmount: number | null;
  /** Entered by an admin (lib/orderEdit createManualOrder) */
  manual?: boolean;
  paymentMethod?: string | null;
  autoHfd?: boolean | null;
  /** Set once an admin cancelled it here (lib/orderCancel) */
  cancelledAt?: string | null;
  refundAmount?: number | null;
  cancelNote?: string | null;
  cancelRestocked?: boolean;
  items: EditableItem[];
}

/** A manual order's status at creation: pending waits for approval, the rest are approved at once */
const NEW_STATUSES: { key: string; label: string }[] = [
  { key: "received", label: "התקבל" },
  { key: "packed", label: "ארוז" },
  { key: "shipped", label: "במשלוח" },
  { key: "done", label: "בוצע" },
  { key: "preorder", label: "הזמנה מוקדמת" },
  { key: "pending", label: "ממתינה לאישור" },
];

/** The website's own delivery fees (app/api/orders), a starting point for a new order */
const DELIVERY_FEE: Record<string, number> = { home: 40, cod: 40, epost: 25, self: 0, store: 0 };

const BLANK_ORDER: EditableOrder = {
  id: "", customerName: "", customerEmail: "", customerPhone: "", address: "", floor: null, apartment: null, city: "",
  deliveryMode: "home", pudoCodeDestination: null, pudoPointName: null, subtotal: 0, delivery: DELIVERY_FEE.home, total: 0,
  status: "new", shipmentNumber: null, codAmount: null, manual: true, paymentMethod: null, autoHfd: true, items: [],
};

interface ProductOption {
  id: string;
  nameHe: string;
  price: number;
  active: boolean;
  stock: number;
  image: string;
  colors: {
    nameHe: string;
    stock: number;
    imageUrl: string | null;
    images: { url: string; sortOrder: number }[];
    sizes: { size: string; stock: number }[];
  }[];
}

interface Line {
  /** React key; an existing line's id is kept apart in `id` */
  key: string;
  id?: string;
  productId: string | null;
  /** Shown for a line whose product was deleted */
  name: string;
  color: string;
  size: string;
  quantity: number;
  price: number;
  /** The line's photo as saved, and the product and colour it belongs to */
  savedImage: string | null;
  savedProductId: string | null;
  savedColor: string;
}

/** "cod" is home delivery paid in cash to the courier; "store" a sale made in the studio */
type Mode = "home" | "cod" | "epost" | "self" | "store";

const inputStyle = { background: "var(--cream-dark)", borderColor: "var(--border)", color: "var(--text)" };
const inputCls = "w-full px-3 py-2 rounded-xl border outline-none text-sm text-right";
const round = (n: number) => Math.round(n * 100) / 100;

function emptyLine(): Line {
  return { key: `new-${Date.now()}-${Math.random()}`, productId: null, name: "", color: "", size: "", quantity: 1, price: 0, savedImage: null, savedProductId: null, savedColor: "" };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-right">
      <span className="text-xs" style={{ color: "var(--text-muted)" }}>{label}</span>
      {children}
    </label>
  );
}

export default function OrderEditor({ order: editedOrder, onClose, onSaved }: {
  /** null creates a new manual order */
  order: EditableOrder | null;
  onClose: () => void;
  onSaved: (order: EditableOrder) => void;
}) {
  const creating = !editedOrder;
  const order = editedOrder ?? BLANK_ORDER;
  const manual = creating || !!order.manual;
  const [products, setProducts] = useState<ProductOption[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "ביטול הזמנה / החזר": its window, and what is typed in it
  const [cancelOpen, setCancelOpen] = useState(false);
  const [refund, setRefund] = useState("");
  const [restock, setRestock] = useState(true);
  const [cancelNote, setCancelNote] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [customer, setCustomer] = useState({
    name: order.customerName,
    phone: order.customerPhone,
    email: order.customerEmail,
    address: order.address === "איסוף עצמי" || order.address === "קנייה בחנות" ? "" : order.address,
    city: order.city,
    floor: order.floor ?? "",
    apartment: order.apartment ?? "",
  });
  const [mode, setMode] = useState<Mode>(
    order.codAmount != null ? "cod"
      : order.deliveryMode === "epost" || order.deliveryMode === "self" || order.deliveryMode === "store" ? order.deliveryMode : "home",
  );
  // Blank until typed, then filled in from the total when cash is picked
  const [codAmount, setCodAmount] = useState<string>(order.codAmount != null ? String(order.codAmount) : "");
  // Once approved, an order keeps its way of paying (lib/orderEdit)
  const paid = order.status === "paid";
  const codLocked = paid && order.codAmount != null;
  const codBlocked = paid && order.codAmount == null;
  // Same for an in-store purchase: approving it already completed and texted it
  const storeLocked = paid && order.deliveryMode === "store";
  const storeBlocked = paid && order.deliveryMode !== "store";
  const locked = codLocked || storeLocked;
  // A manual order's payment (cash on delivery is the "cod" mode), HFD choice and, when new, status
  const [payment, setPayment] = useState<string>(order.paymentMethod ?? "card");
  const [autoHfd, setAutoHfd] = useState(order.autoHfd ?? false);
  const [status, setStatus] = useState("received");
  const [pudoName, setPudoName] = useState(order.pudoPointName ?? "");
  const [pudoCode, setPudoCode] = useState(order.pudoCodeDestination ?? "");
  const [delivery, setDelivery] = useState(order.delivery);
  // The coupon's share, which sits on no line: lines − subtotal
  const originalLinesTotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);
  const [discount, setDiscount] = useState(Math.max(0, round(originalLinesTotal - order.subtotal)));
  const [lines, setLines] = useState<Line[]>(() => creating ? [emptyLine()] : order.items.map((i) => ({
    key: i.id, id: i.id, productId: i.productId, name: i.productName || DELETED_PRODUCT_NAME,
    color: i.color ?? "", size: i.size, quantity: i.quantity, price: i.price,
    savedImage: i.productImage || i.product?.image || null, savedProductId: i.productId, savedColor: i.color ?? "",
  })));

  useEffect(() => {
    fetch("/api/products?withStock=1")
      .then((r) => r.json())
      .then((data) => setProducts(Array.isArray(data) ? data : []))
      .catch(() => setLoadError(true));
  }, []);

  // Escape closes, like the other admin dialogs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || saving) return;
      // The refund window closes first, the editor on the next press
      if (cancelOpen) setCancelOpen(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving, cancelOpen]);

  const productMap = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const sortedProducts = useMemo(
    () => (products ?? []).slice().sort((a, b) => Number(b.active) - Number(a.active) || a.nameHe.localeCompare(b.nameHe, "he")),
    [products],
  );

  const linesTotal = lines.reduce((s, l) => s + (Number(l.price) || 0) * (Number(l.quantity) || 0), 0);
  const appliedDiscount = Math.min(discount || 0, linesTotal);
  const newTotal = round(linesTotal - appliedDiscount + (delivery || 0));
  const totalChanged = !creating && newTotal !== order.total;
  // HFD delivers home and pickup-point orders; cash on delivery is opened by hand
  const hfdPossible = mode === "home" || mode === "epost";
  // A new order is approved on saving unless it is left pending; a store sale is complete at once
  const approvesNow = creating && status !== "pending";

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  /** A product picked for a line: its first colour and size, and its price */
  function pickProduct(key: string, productId: string) {
    const p = productMap.get(productId);
    const color = p?.colors[0];
    updateLine(key, {
      productId: productId || null,
      color: color?.nameHe ?? "",
      size: color?.sizes[0]?.size ?? "",
      price: p?.price ?? 0,
    });
  }

  function pickColor(key: string, line: Line, colorName: string) {
    const color = productMap.get(line.productId ?? "")?.colors.find((c) => c.nameHe === colorName);
    const keepSize = color?.sizes.some((s) => s.size === line.size);
    updateLine(key, { color: colorName, size: keepSize ? line.size : color?.sizes[0]?.size ?? "" });
  }

  function addLine() {
    setLines((prev) => [...prev, emptyLine()]);
  }

  function pickMode(next: Mode) {
    // A new order starts from the website's fee for the delivery picked
    const fee = creating ? DELIVERY_FEE[next] : next === "store" ? 0 : delivery;
    if (next === "cod" && codAmount === "") setCodAmount(String(round(newTotal - (delivery || 0) + fee)));
    // Nothing ships from the studio
    setDelivery(fee);
    if (next === "store" && status !== "pending") setStatus("done");
    setMode(next);
  }

  /** "cod" in the payment list is the cash-on-delivery mode */
  function pickPayment(next: string) {
    if (next === "cod") { pickMode("cod"); return; }
    setPayment(next);
    if (mode === "cod") pickMode("home");
  }

  /** How many of a line's product/colour/size are in stock, or null when unknown */
  function stockOf(line: Line): number | null {
    const product = line.productId ? productMap.get(line.productId) : undefined;
    if (!product) return null;
    if (product.colors.length === 0) return product.stock;
    const color = product.colors.find((c) => c.nameHe === line.color);
    if (!color) return null;
    if (color.sizes.length === 0) return color.stock;
    return color.sizes.find((s) => s.size === line.size)?.stock ?? null;
  }

  async function cancelOrder() {
    setCancelError(null);
    const amount = Number(refund);
    if (refund.trim() === "" || !Number.isFinite(amount) || amount < 0) { setCancelError("יש להזין כמה זוכה הלקוח (אפשר 0)"); return; }
    setSaving(true);
    const res = await fetch(`/api/orders/${order.id}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refundAmount: amount, restock: paid && restock, note: cancelNote }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok) { setCancelError(data?.error ?? "ביטול ההזמנה נכשל — נסו שוב"); return; }
    notifyTasksChanged();
    onSaved(data);
  }

  async function save() {
    setError(null);
    if (lines.length === 0) { setError("בהזמנה חייב להיות לפחות פריט אחד"); return; }
    const cod = mode === "cod" ? Number(codAmount) : null;
    if (cod !== null && (codAmount.trim() === "" || !Number.isFinite(cod) || cod < 0)) { setError("יש להזין סכום לתשלום לשליח"); return; }
    if (lines.some((l) => !l.id && !l.productId)) { setError("יש לבחור מוצר לכל פריט חדש"); return; }
    setSaving(true);
    const res = await fetch(creating ? "/api/admin/orders" : `/api/orders/${order.id}`, {
      method: creating ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(manual ? { paymentMethod: mode === "cod" ? null : payment, autoHfd: hfdPossible && autoHfd } : {}),
        ...(creating ? { status } : {}),
        customer,
        deliveryMode: mode === "cod" ? "home" : mode,
        codAmount: cod,
        pudoPointName: pudoName,
        pudoCodeDestination: pudoCode,
        delivery: Number(delivery) || 0,
        discount: Number(discount) || 0,
        items: lines.map((l) => ({
          id: l.id,
          productId: l.productId,
          color: l.color || null,
          size: l.size,
          quantity: Number(l.quantity),
          price: Number(l.price),
        })),
      }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok) { setError(data?.error ?? (creating ? "יצירת ההזמנה נכשלה — נסו שוב" : "השמירה נכשלה — נסו שוב")); return; }
    notifyTasksChanged();
    onSaved(data);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch sm:items-center justify-center sm:p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={() => !saving && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={creating ? "הזמנה חדשה" : "עריכת הזמנה"}
        className="w-full sm:max-w-2xl sm:rounded-2xl shadow-xl flex flex-col max-h-[100dvh] sm:max-h-[92dvh]"
        style={{ background: "var(--cream)", border: "1px solid var(--border)" }}
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <h2 className="font-extrabold text-lg" style={{ color: "var(--text)" }}>
            {creating ? "הזמנה חדשה" : <>עריכת הזמנה <span className="font-mono text-sm" style={{ color: "var(--text-muted)" }}>#{order.id.slice(-6).toUpperCase()}</span></>}
          </h2>
          <button onClick={onClose} disabled={saving} className="p-1 hover:opacity-70" aria-label="סגור" style={{ color: "var(--text-muted)" }}>
            <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
          {order.shipmentNumber && (
            <p role="note" className="text-xs px-3 py-2 rounded-xl" style={{ background: "#fffbeb", color: "#92400e", border: "1px solid #f59e0b" }}>
              ההזמנה כבר נשלחה ל-HFD (משלוח {order.shipmentNumber}). שינוי כאן לא מעדכן את המשלוח אצל HFD — אם הכתובת או הפריטים השתנו, יש לעדכן גם מולם.
            </p>
          )}

          {/* Customer */}
          <section className="flex flex-col gap-3">
            <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>פרטי לקוח</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="שם"><input className={inputCls} style={inputStyle} value={customer.name} onChange={(e) => setCustomer((c) => ({ ...c, name: e.target.value }))} /></Field>
              <Field label="טלפון"><input className={inputCls} style={inputStyle} dir="ltr" type="tel" value={customer.phone} onChange={(e) => setCustomer((c) => ({ ...c, phone: e.target.value }))} /></Field>
              <Field label="אימייל"><input className={inputCls} style={inputStyle} dir="ltr" type="email" value={customer.email} onChange={(e) => setCustomer((c) => ({ ...c, email: e.target.value }))} /></Field>
            </div>
          </section>

          {/* Delivery */}
          <section className="flex flex-col gap-3">
            <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>משלוח</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="שיטת משלוח">
                <select className={inputCls} style={inputStyle} value={mode} onChange={(e) => pickMode(e.target.value as Mode)}>
                  <option value="home" disabled={locked}>משלוח עד הבית</option>
                  <option value="cod" disabled={codBlocked || storeLocked}>משלוח עד הבית — מזומן לשליח{codBlocked && !storeLocked ? " (ההזמנה כבר שולמה)" : ""}</option>
                  <option value="epost" disabled={locked}>נקודת איסוף</option>
                  <option value="self" disabled={locked}>איסוף עצמי</option>
                  <option value="store" disabled={storeBlocked}>קנייה בחנות{storeBlocked ? " (ההזמנה כבר אושרה)" : ""}</option>
                </select>
              </Field>
              <Field label="דמי משלוח (₪)">
                <input className={inputCls} style={inputStyle} type="number" min={0} step="any" inputMode="decimal" value={delivery} onChange={(e) => setDelivery(e.target.value === "" ? 0 : Number(e.target.value))} />
              </Field>
            </div>
            {mode === "cod" && (
              <div className="flex flex-col gap-2 p-3 rounded-xl border" style={{ borderColor: "#f59e0b", background: "#fffbeb" }}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="סכום לתשלום לשליח במזומן (₪)">
                    <input className={inputCls} style={{ ...inputStyle, background: "#fff" }} type="number" min={0} step="any" inputMode="decimal" value={codAmount} onChange={(e) => setCodAmount(e.target.value)} />
                  </Field>
                  {codAmount !== "" && Number(codAmount) !== newTotal && (
                    <button type="button" onClick={() => setCodAmount(String(newTotal))} className="self-end text-xs underline text-right py-2 hover:opacity-70" style={{ color: "#92400e" }}>
                      עדכן לסה״כ ההזמנה (₪{newTotal})
                    </button>
                  )}
                </div>
                <p className="text-xs" style={{ color: "#92400e" }}>
                  {codLocked
                    ? "ההזמנה כבר אושרה והלקוח קיבל SMS עם הסכום. שינוי הסכום כאן לא שולח הודעה חדשה."
                    : approvesNow
                    ? "בשמירה יישלח ללקוח SMS עם פרטי ההזמנה והסכום לתשלום לשליח, והמלאי יעודכן. לא ייפתח משלוח ב-HFD — יש לפתוח אותו ידנית."
                    : "אחרי השמירה ההזמנה תחכה לאישור שלך בהזמנות הממתינות. באישור יישלח ללקוח SMS עם פרטי ההזמנה והסכום לתשלום לשליח, והמלאי יעודכן. לא ייפתח משלוח ב-HFD — יש לפתוח אותו ידנית."}
                </p>
              </div>
            )}
            {mode === "store" && (
              <p className="text-xs p-3 rounded-xl border" style={{ borderColor: "#16a34a", background: "#f0fdf4", color: "#166534" }}>
                {storeLocked
                  ? "קנייה בחנות — ההזמנה כבר אושרה, הועברה להזמנות שבוצעו והלקוח קיבל SMS. שינוי כאן לא שולח הודעה חדשה."
                  : approvesNow
                  ? "קנייה בחנות: בשמירה ההזמנה תיכנס ישירות להזמנות שבוצעו, המלאי יעודכן ויישלח ללקוח SMS עם מספר ההזמנה, הפריטים, המידות, הכמויות והסכום. לא ייפתח משלוח ב-HFD."
                  : "קנייה בחנות: אחרי השמירה ההזמנה תחכה לאישור שלך בהזמנות הממתינות. באישור לא ייפתח משלוח ב-HFD, ההזמנה תעבור ישירות להזמנות שבוצעו, המלאי יעודכן ויישלח ללקוח SMS עם מספר ההזמנה, הפריטים, המידות, הכמויות והסכום."}
              </p>
            )}
            {mode === "epost" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="שם נקודת האיסוף"><input className={inputCls} style={inputStyle} value={pudoName} onChange={(e) => setPudoName(e.target.value)} /></Field>
                <Field label="קוד נקודה (HFD)"><input className={inputCls} style={inputStyle} dir="ltr" value={pudoCode} onChange={(e) => setPudoCode(e.target.value)} /></Field>
              </div>
            )}
            {mode !== "self" && mode !== "store" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2"><Field label="כתובת"><input className={inputCls} style={inputStyle} value={customer.address} onChange={(e) => setCustomer((c) => ({ ...c, address: e.target.value }))} /></Field></div>
                <div className="col-span-2"><Field label="עיר"><input className={inputCls} style={inputStyle} value={customer.city} onChange={(e) => setCustomer((c) => ({ ...c, city: e.target.value }))} /></Field></div>
                <Field label="קומה"><input className={inputCls} style={inputStyle} value={customer.floor} onChange={(e) => setCustomer((c) => ({ ...c, floor: e.target.value }))} /></Field>
                <Field label="דירה"><input className={inputCls} style={inputStyle} value={customer.apartment} onChange={(e) => setCustomer((c) => ({ ...c, apartment: e.target.value }))} /></Field>
              </div>
            )}
          </section>

          {/* Items */}
          <section className="flex flex-col gap-3">
            <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>פריטים</h3>
            {loadError && <p className="text-xs" style={{ color: "var(--maroon)" }}>טעינת המוצרים נכשלה — רעננו את הדף</p>}
            {lines.map((line) => {
              const product = line.productId ? productMap.get(line.productId) : undefined;
              const deleted = !!line.id && !line.productId;
              const color = product?.colors.find((c) => c.nameHe === line.color);
              const sizes = color?.sizes ?? [];
              // Same product and colour keeps its saved photo; otherwise the one saving will take
              const image = line.productId === line.savedProductId && line.color === line.savedColor
                ? line.savedImage
                : product ? snapshotImage(product, line.color) : null;
              return (
                <div key={line.key} className="flex flex-col gap-2 p-3 rounded-xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
                  <div className="flex items-end gap-2">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={image} alt="" className="w-[38px] h-[38px] rounded-lg object-cover flex-shrink-0" loading="lazy" />
                    ) : (
                      <span className="w-[38px] h-[38px] rounded-lg flex-shrink-0" style={{ background: "var(--cream)" }} />
                    )}
                    <div className="flex-1 min-w-0">
                      {deleted ? (
                        <Field label="מוצר">
                          <p className="text-sm py-2" style={{ color: "var(--text)" }}>{line.name} <span className="text-xs" style={{ color: "var(--text-muted)" }}>(המוצר נמחק מהאתר — אפשר לשנות כמות ומחיר בלבד)</span></p>
                        </Field>
                      ) : (
                        <Field label="מוצר">
                          <select className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} value={line.productId ?? ""} onChange={(e) => pickProduct(line.key, e.target.value)} disabled={!products}>
                            <option value="">{products ? "בחרו מוצר" : "טוען מוצרים..."}</option>
                            {sortedProducts.map((p) => (
                              <option key={p.id} value={p.id}>{p.nameHe}{p.active ? "" : " (לא פעיל)"}</option>
                            ))}
                            {/* A product still loading, or not in the list */}
                            {line.productId && products && !product && <option value={line.productId}>{line.name}</option>}
                          </select>
                        </Field>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      className="flex-shrink-0 p-2 rounded-xl hover:opacity-70"
                      style={{ color: "var(--maroon)" }}
                      aria-label="הסר פריט"
                      title="הסר פריט"
                    >
                      <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {deleted ? (
                      <>
                        <Field label="צבע"><p className="text-sm py-2" style={{ color: "var(--text)" }}>{line.color || "—"}</p></Field>
                        <Field label="מידה"><p className="text-sm py-2" style={{ color: "var(--text)" }}>{line.size || "—"}</p></Field>
                      </>
                    ) : (
                      <>
                        <Field label="צבע">
                          {product && product.colors.length > 0 ? (
                            <select className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} value={line.color} onChange={(e) => pickColor(line.key, line, e.target.value)}>
                              {!color && <option value={line.color}>{line.color || "בחרו צבע"}</option>}
                              {product.colors.map((c) => <option key={c.nameHe} value={c.nameHe}>{c.nameHe}</option>)}
                            </select>
                          ) : (
                            <p className="text-sm py-2" style={{ color: "var(--text-muted)" }}>—</p>
                          )}
                        </Field>
                        <Field label="מידה">
                          {sizes.length > 0 ? (
                            <select className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} value={line.size} onChange={(e) => updateLine(line.key, { size: e.target.value })}>
                              {!sizes.some((s) => s.size === line.size) && <option value={line.size}>{line.size || "בחרו מידה"}</option>}
                              {sizes.map((s) => <option key={s.size} value={s.size}>{s.size} (במלאי {s.stock})</option>)}
                            </select>
                          ) : (
                            <input className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} value={line.size} onChange={(e) => updateLine(line.key, { size: e.target.value })} />
                          )}
                        </Field>
                      </>
                    )}
                    <Field label="כמות">
                      <input className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} type="number" min={1} max={100} step={1} inputMode="numeric" value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))) })} />
                    </Field>
                    <Field label="מחיר ליחידה (₪)">
                      <input className={inputCls} style={{ ...inputStyle, background: "var(--cream)" }} type="number" min={0} step="any" inputMode="decimal" value={line.price}
                        onChange={(e) => updateLine(line.key, { price: e.target.value === "" ? 0 : Number(e.target.value) })} />
                    </Field>
                  </div>
                  {order.status !== "paid" && (() => {
                    // Stock is taken on approval; past what is left it goes to 0 and the admins are warned
                    const left = stockOf(line);
                    return left !== null && line.quantity > left ? (
                      <p className="text-xs" style={{ color: "#92400e" }}>
                        {left === 0 ? "אין מלאי לפריט הזה" : `במלאי נותרו רק ${left}`} — אפשר להמשיך, והמלאי יתאפס באישור.
                      </p>
                    ) : null;
                  })()}
                </div>
              );
            })}
            <button type="button" onClick={addLine} className="self-start px-4 py-2 rounded-xl text-sm font-bold border hover:opacity-70" style={{ borderColor: "var(--text)", color: "var(--text)" }}>
              + הוסף פריט
            </button>
            {order.status === "paid" && (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                ההזמנה שולמה, לכן המלאי יתעדכן לפי השינוי: פריט שהוסר או הוקטן חוזר למלאי, ופריט שנוסף או הוגדל יורד מהמלאי. אם אין מספיק מלאי — השמירה תיעצר.
              </p>
            )}
          </section>

          {/* Totals */}
          <section className="flex flex-col gap-3">
            <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>סכומים</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label={manual ? "הנחה (₪)" : "הנחת קופון (₪)"}>
                <input className={inputCls} style={inputStyle} type="number" min={0} step="any" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value === "" ? 0 : Number(e.target.value))} />
              </Field>
              <div className="flex flex-col gap-1 text-right text-sm" style={{ color: "var(--text-muted)" }}>
                <span>פריטים: ₪{round(linesTotal)}</span>
                {appliedDiscount > 0 && <span>הנחה: −₪{round(appliedDiscount)}</span>}
                <span>משלוח: ₪{round(delivery || 0)}</span>
                <span className="font-extrabold text-base" style={{ color: "var(--text)" }}>סה״כ: ₪{newTotal}</span>
              </div>
            </div>
            {totalChanged && mode !== "cod" && (
              <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "#fffbeb", color: "#92400e", border: "1px solid #f59e0b" }}>
                הסכום משתנה מ-₪{order.total} ל-₪{newTotal}. העריכה לא מחייבת ולא מזכה את הלקוח — את ההפרש יש לגבות או להחזיר ב-Hyp{paid ? ", ותזכורת לכך תתווסף למשימות" : ""}.
              </p>
            )}
          </section>

          {/* Payment, HFD and status — a manual order's own choices */}
          {manual && (
            <section className="flex flex-col gap-3">
              <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>{creating ? "תשלום וסטטוס" : "תשלום"}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="אמצעי תשלום">
                  <select className={inputCls} style={inputStyle} value={mode === "cod" ? "cod" : payment} onChange={(e) => pickPayment(e.target.value)}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m} disabled={codLocked}>{PAYMENT_METHOD_LABEL[m]}</option>
                    ))}
                    <option value="cod" disabled={codBlocked || storeLocked || mode === "store"}>מזומן לשליח (משלוח עד הבית)</option>
                  </select>
                </Field>
                {creating && (
                  <Field label="סטטוס ההזמנה">
                    <select className={inputCls} style={inputStyle} value={status} onChange={(e) => setStatus(e.target.value)}>
                      {NEW_STATUSES.filter((st) => mode !== "store" || st.key === "done" || st.key === "pending").map((st) => (
                        <option key={st.key} value={st.key}>{st.label}</option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
              {hfdPossible && (creating || order.status === "pending") && (
                <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--text)" }}>
                  <input type="checkbox" className="w-4 h-4" checked={autoHfd} onChange={(e) => setAutoHfd(e.target.checked)} />
                  לפתוח משלוח ב-HFD אוטומטית {creating ? "ביצירת ההזמנה" : "באישור ההזמנה"}
                </label>
              )}
              {creating && (
                <p className="text-xs p-3 rounded-xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)", color: "var(--text-muted)" }}>
                  {status === "pending"
                    ? "ההזמנה תיכנס להזמנות הממתינות. כשתאשר אותה שם — המלאי יעודכן, יישלח ללקוח SMS אישור עם הפריטים"
                      + (hfdPossible && autoHfd ? " וייפתח משלוח ב-HFD." : ". לא ייפתח משלוח ב-HFD.")
                    : `בשמירה ההזמנה תיכנס ל״${NEW_STATUSES.find((st) => st.key === (mode === "store" ? "done" : status))?.label}״, המלאי יעודכן ויישלח ללקוח SMS אישור עם הפריטים שרכש`
                      + (status === "preorder"
                        ? ". המשלוח ייפתח בשחרור ההזמנה המוקדמת."
                        : hfdPossible && autoHfd ? " וייפתח משלוח ב-HFD." : ". לא ייפתח משלוח ב-HFD.")}
                  {" "}ההזמנה תיכנס לנתוני המכירות כמו כל הזמנה, ואפשר לערוך אותה בהמשך.
                </p>
              )}
            </section>
          )}

          {/* Cancel / refund — any stage, all by hand: no HFD, no SMS */}
          {!creating && (order.status === "cancelled" ? (
            <section className="flex flex-col gap-1 p-3 rounded-xl border text-sm" style={{ borderColor: "var(--maroon)", background: "#fdf2f2", color: "var(--maroon)" }}>
              <h3 className="font-bold">ההזמנה בוטלה{order.cancelledAt ? ` ב-${new Date(order.cancelledAt).toLocaleDateString("he-IL")}` : ""}</h3>
              <p className="text-xs">
                {order.refundAmount != null ? `זוכה ללקוח: ₪${order.refundAmount}` : "בוטלה דרך HFD"}
                {order.cancelledAt && (order.cancelRestocked ? " · הפריטים הוחזרו למלאי" : " · הפריטים לא הוחזרו למלאי")}
              </p>
              {order.cancelNote && <p className="text-xs">הערה: {order.cancelNote}</p>}
            </section>
          ) : (
            <section className="flex flex-col gap-2 pt-4 border-t" style={{ borderColor: "var(--border)" }}>
              <h3 className="font-bold text-sm" style={{ color: "var(--text)" }}>ביטול הזמנה / החזר</h3>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                מבטל את ההזמנה בכל שלב שהיא נמצאת ורושם כמה כסף הוחזר ללקוח. את הזיכוי עצמו מבצעים ידנית — האתר לא מזכה, לא פונה ל-HFD ולא שולח SMS.
              </p>
              <button
                type="button"
                onClick={() => { setCancelError(null); setCancelOpen(true); }}
                disabled={saving}
                className="self-start px-4 py-2 rounded-xl text-sm font-bold border hover:opacity-70 disabled:opacity-50"
                style={{ borderColor: "var(--maroon)", color: "var(--maroon)" }}
              >
                ביטול הזמנה / החזר
              </button>
            </section>
          ))}
        </div>

        {cancelOpen && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={() => !saving && setCancelOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="ביטול הזמנה / החזר"
              className="w-full max-w-md rounded-2xl shadow-xl p-5 flex flex-col gap-4"
              style={{ background: "var(--cream)", border: "1px solid var(--border)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col gap-1">
                <h3 className="font-extrabold text-lg" style={{ color: "var(--text)" }}>ביטול הזמנה / החזר</h3>
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  {order.customerName} · הזמנה #{order.id.slice(-6).toUpperCase()} · שולם ₪{order.total}
                </p>
              </div>

              <Field label="כמה כסף זוכה הלקוח? (₪)">
                <input
                  className={inputCls}
                  style={{ ...inputStyle, background: "#fff" }}
                  type="number" min={0} step="any" inputMode="decimal" autoFocus
                  value={refund}
                  placeholder={`לדוגמה ${order.total}`}
                  onChange={(e) => setRefund(e.target.value)}
                />
              </Field>
              <div className="flex gap-2 flex-wrap -mt-2">
                {[order.total, round(order.total - order.delivery), 0]
                  .filter((v, i, a) => v >= 0 && a.indexOf(v) === i)
                  .map((v) => (
                    <button key={v} type="button" onClick={() => setRefund(String(v))}
                      className="px-3 py-1 rounded-lg text-xs border hover:opacity-70"
                      style={{ borderColor: "var(--border)", color: "var(--text)" }}>
                      {v === order.total ? `כל הסכום (₪${v})` : v === 0 ? "ללא זיכוי (₪0)" : `בלי המשלוח (₪${v})`}
                    </button>
                  ))}
              </div>

              {paid ? (
                <label className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: "var(--text)" }}>
                  <input type="checkbox" className="w-4 h-4 mt-0.5" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                  <span>
                    להחזיר את הפריטים למלאי ({order.items.reduce((s, i) => s + i.quantity, 0)} יח׳)
                    <span className="block text-xs" style={{ color: "var(--text-muted)" }}>הורידו את הסימון אם הפריטים לא חזרו אליכם או לא תקינים</span>
                  </span>
                </label>
              ) : (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>ההזמנה עוד לא אושרה, לכן המלאי לא ירד עבורה — אין מה להחזיר למלאי.</p>
              )}

              <Field label="סיבה / הערה (לא חובה)">
                <textarea className={inputCls} style={{ ...inputStyle, background: "#fff" }} rows={2} maxLength={300} value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} />
              </Field>

              <p className="text-xs p-3 rounded-xl" style={{ background: "#fffbeb", color: "#92400e", border: "1px solid #f59e0b" }}>
                את הזיכוי מבצעים ידנית (Hyp, מזומן, ביט...) — כאן רק נרשם הסכום, ותזכורת לזיכוי תתווסף למשימות (אייקון הצ׳אט למעלה). לא נשלח SMS ללקוח ושום דבר לא נשלח ל-HFD.
                {order.shipmentNumber && ` המשלוח ${order.shipmentNumber} נשאר פתוח ב-HFD — אם צריך, יש לבטל אותו מולם (גם זה יתווסף למשימות).`}
                {" "}ההזמנה תעבור ל״בוטלו״ ותצא מנתוני ההזמנות והמכירות.
              </p>

              {cancelError && <p role="alert" className="text-sm" style={{ color: "var(--maroon)" }}>{cancelError}</p>}
              <div className="flex gap-3">
                <button type="button" onClick={() => setCancelOpen(false)} disabled={saving} className="flex-1 py-3 rounded-xl border font-medium hover:opacity-70" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>חזרה</button>
                <button type="button" onClick={cancelOrder} disabled={saving} className="flex-1 py-3 rounded-xl font-bold disabled:opacity-50" style={{ background: "var(--maroon)", color: "#fff" }}>
                  {saving ? "מבטל..." : refund.trim() !== "" && Number(refund) >= 0 ? `בטל הזמנה · זיכוי ₪${Number(refund)}` : "בטל הזמנה"}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="px-5 py-4 border-t flex flex-col gap-2" style={{ borderColor: "var(--border)" }}>
          {error && <p role="alert" className="text-sm text-right" style={{ color: "var(--maroon)" }}>{error}</p>}
          <div className="flex gap-3">
            <button onClick={onClose} disabled={saving} className="flex-1 py-3 rounded-xl border font-medium hover:opacity-70" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>ביטול</button>
            <button onClick={save} disabled={saving || !products} className="flex-1 py-3 rounded-xl font-bold disabled:opacity-50" style={{ background: "var(--text)", color: "var(--cream)" }}>
              {saving ? "שומר..." : creating ? "צור הזמנה" : "שמור שינויים"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
