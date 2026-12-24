"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import ConfirmModal from "@/components/ConfirmModal";
import ExchangeCreator from "@/components/ExchangeCreator";
import { notifyTasksChanged } from "@/lib/adminTasksClient";

/**
 * Exchange requests ("קריאות החלפה"), apart from orders: they never count in
 * orders or sales. The replacement moves through its own stages, each texting
 * the customer; the returned items go back to stock only when marked received
 * and in good condition.
 */

interface ExchangeItem {
  id: string;
  direction: "return" | "send";
  productName: string;
  productImage: string | null;
  color: string | null;
  size: string;
  quantity: number;
}

interface Exchange {
  id: string;
  orderId: string;
  status: "open" | "done" | "cancelled";
  stage: "opened" | "packed" | "shipped" | "delivered";
  returnStatus: "awaiting" | "ok" | "damaged";
  returnCheckedAt: string | null;
  customerName: string;
  customerPhone: string;
  address: string;
  floor: string | null;
  apartment: string | null;
  city: string;
  shipmentNumber: string | null;
  note: string;
  restockedOnCancel: boolean;
  cancelledAt: string | null;
  createdAt: string;
  items: ExchangeItem[];
}

const STAGES: { key: Exchange["stage"]; label: string }[] = [
  { key: "opened", label: "נפתחה" },
  { key: "packed", label: "ארוז" },
  { key: "shipped", label: "נשלח" },
  { key: "delivered", label: "נמסר" },
];
const NEXT: Record<Exchange["stage"], { stage: Exchange["stage"]; label: string } | null> = {
  opened: { stage: "packed", label: "סמן כארוז" },
  packed: { stage: "shipped", label: "סמן כנשלח" },
  shipped: { stage: "delivered", label: "סמן כנמסר" },
  delivered: null,
};
const TABS = [
  { key: "open", label: "פתוחות" },
  { key: "done", label: "הושלמו" },
  { key: "cancelled", label: "בוטלו" },
] as const;

const shortId = (id: string) => id.slice(-6).toUpperCase();
const itemLine = (i: ExchangeItem) => `${[i.color, i.size && `מידה ${i.size}`].filter(Boolean).join(" · ")} · ×${i.quantity}`;
const inputCls = "w-full px-3 py-2 rounded-xl border outline-none text-sm text-right";
const inputStyle = { background: "var(--cream)", borderColor: "var(--border)", color: "var(--text)" };

function matches(ex: Exchange, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  return ex.customerName.toLowerCase().includes(q)
    || shortId(ex.id).toLowerCase() === q || shortId(ex.orderId).toLowerCase() === q
    || (digits.length >= 3 && ex.customerPhone.replace(/\D/g, "").includes(digits));
}

function ItemRow({ item }: { item: ExchangeItem }) {
  return (
    <div className="flex items-center gap-2.5">
      {item.productImage
        ? <img src={item.productImage} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
        : <div className="w-10 h-10 rounded-lg flex-shrink-0" style={{ background: "var(--cream-dark)" }} />}
      <div className="text-sm leading-tight" style={{ color: "var(--text)" }}>
        {item.productName}
        <span className="block text-xs" style={{ color: "var(--text-muted)" }}>{itemLine(item)}</span>
      </div>
    </div>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone: "neutral" | "good" | "warn" | "bad" }) {
  const styles = {
    neutral: { background: "var(--cream-dark)", color: "var(--text)" },
    good: { background: "#dcfce7", color: "#166534" },
    warn: { background: "#fef3c7", color: "#92400e" },
    bad: { background: "#fee2e2", color: "#991b1b" },
  }[tone];
  return <span className="px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap" style={styles}>{children}</span>;
}

function ExchangeCard({ ex, onChange }: { ex: Exchange; onChange: (ex: Exchange) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<null | { message: string; label: string; run: () => void; danger: boolean }>(null);
  const [shipment, setShipment] = useState(ex.shipmentNumber ?? "");
  const [note, setNote] = useState(ex.note);
  const [editingAddress, setEditingAddress] = useState(false);
  const [addr, setAddr] = useState({ customerName: ex.customerName, customerPhone: ex.customerPhone, address: ex.address, floor: ex.floor ?? "", apartment: ex.apartment ?? "", city: ex.city });

  const open = ex.status === "open";
  const returns = ex.items.filter((i) => i.direction === "return");
  const sends = ex.items.filter((i) => i.direction === "send");
  const stageIndex = STAGES.findIndex((s) => s.key === ex.stage);
  const next = NEXT[ex.stage];
  const notSent = ex.stage === "opened" || ex.stage === "packed";

  async function act(key: string, body: Record<string, unknown>, url = `/api/admin/exchanges/${ex.id}`) {
    setBusy(key);
    setError("");
    setNotice("");
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (!res?.ok) { setError(data.error ?? "העדכון נכשל — נסו שוב"); return false; }
    if (data.warning) setNotice(data.warning);
    onChange(data.exchange);
    notifyTasksChanged();
    return true;
  }

  const address = `${ex.address}${ex.floor ? `, קומה ${ex.floor}` : ""}${ex.apartment ? `, דירה ${ex.apartment}` : ""}, ${ex.city}`;
  const btn = "px-3 py-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-80 disabled:opacity-50";

  return (
    <div className="rounded-2xl border p-4 sm:p-5 space-y-4" style={{ borderColor: "var(--border)", background: "var(--cream)" }}>
      {confirm && (
        <ConfirmModal
          message={confirm.message}
          confirmLabel={confirm.label}
          danger={confirm.danger}
          onConfirm={() => { const run = confirm.run; setConfirm(null); run(); }}
          onCancel={() => setConfirm(null)}
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="font-extrabold" style={{ color: "var(--text)" }}>
            החלפה #{shortId(ex.id)}
            <span className="font-medium text-sm" style={{ color: "var(--text-muted)" }}> · להזמנה #{shortId(ex.orderId)}</span>
          </p>
          <p className="text-sm mt-0.5" style={{ color: "var(--text)" }}>
            {ex.customerName} · <a href={`tel:${ex.customerPhone}`} className="underline hover:opacity-70">{ex.customerPhone}</a>
          </p>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            נפתחה {new Date(ex.createdAt).toLocaleDateString("he-IL")} · {address}
          </p>
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {ex.status === "done" && <Chip tone="good">הושלמה</Chip>}
          {ex.status === "cancelled" && <Chip tone="bad">בוטלה</Chip>}
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        {/* Coming back */}
        <div className="rounded-xl border p-3 space-y-2.5" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold" style={{ color: "var(--text-muted)" }}>מוחזר מהלקוח</p>
            {ex.returnStatus === "awaiting" && <Chip tone="warn">ממתין להחזרה</Chip>}
            {ex.returnStatus === "ok" && <Chip tone="good">התקבל תקין · הוחזר למלאי</Chip>}
            {ex.returnStatus === "damaged" && <Chip tone="bad">התקבל לא תקין · לא הוחזר למלאי</Chip>}
          </div>
          {returns.map((i) => <ItemRow key={i.id} item={i} />)}
          {open && ex.returnStatus === "awaiting" && (
            <div className="flex gap-2 flex-wrap pt-1">
              <button
                className={btn} style={{ background: "var(--text)", color: "var(--cream)" }} disabled={!!busy}
                onClick={() => setConfirm({
                  message: "לסמן שהמוצר המוחזר התקבל בסטודיו ונמצא תקין? הוא יחזור למלאי, והלקוח יקבל SMS.",
                  label: "התקבל ותקין", danger: false,
                  run: () => act("return-ok", { action: "return", ok: true }),
                })}
              >
                {busy === "return-ok" ? "מעדכן…" : "התקבל ותקין — החזר למלאי"}
              </button>
              <button
                className={`${btn} border`} style={{ borderColor: "var(--border)", color: "var(--maroon)" }} disabled={!!busy}
                onClick={() => setConfirm({
                  message: "לסמן שהמוצר המוחזר התקבל אבל לא תקין? הוא לא יחזור למלאי, ולא יישלח SMS ללקוח.",
                  label: "התקבל לא תקין", danger: true,
                  run: () => act("return-bad", { action: "return", ok: false }),
                })}
              >
                התקבל לא תקין
              </button>
            </div>
          )}
        </div>

        {/* Going out */}
        <div className="rounded-xl border p-3 space-y-2.5" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold" style={{ color: "var(--text-muted)" }}>נשלח ללקוח</p>
            {ex.status === "cancelled"
              ? <Chip tone="neutral">{ex.restockedOnCancel ? "הוחזר למלאי בביטול" : "נשלח לפני הביטול"}</Chip>
              : <Chip tone={ex.stage === "delivered" ? "good" : "neutral"}>{STAGES[stageIndex]?.label}</Chip>}
          </div>
          {sends.map((i) => <ItemRow key={i.id} item={i} />)}
          {ex.status !== "cancelled" && (
            <ol className="flex items-center gap-1 pt-1" aria-label="שלבי המשלוח">
              {STAGES.map((s, idx) => (
                <li key={s.key} className="flex-1 text-center">
                  <div className="h-1.5 rounded-full" style={{ background: idx <= stageIndex ? "var(--text)" : "var(--border)" }} />
                  <span className="text-[11px]" style={{ color: idx <= stageIndex ? "var(--text)" : "var(--text-muted)" }}>{s.label}</span>
                </li>
              ))}
            </ol>
          )}
          {ex.shipmentNumber && <p className="text-xs" style={{ color: "var(--text)" }}>מספר משלוח: <span className="font-mono font-bold">{ex.shipmentNumber}</span></p>}
          {open && next && (
            <div className="space-y-2 pt-1">
              {next.stage === "shipped" && !ex.shipmentNumber && (
                <div className="flex gap-2">
                  <input className={inputCls} style={inputStyle} placeholder="מספר משלוח (לא חובה)" value={shipment} onChange={(e) => setShipment(e.target.value)} />
                  <button
                    className={`${btn} border whitespace-nowrap`} style={{ borderColor: "var(--border)", color: "var(--text)" }} disabled={!!busy}
                    onClick={() => setConfirm({
                      message: `לפתוח משלוח עד הבית ב-HFD לכתובת: ${address}?`,
                      label: "פתח משלוח", danger: false,
                      run: () => act("hfd", {}, `/api/admin/exchanges/${ex.id}/hfd`),
                    })}
                  >
                    {busy === "hfd" ? "פותח…" : "פתח משלוח ב-HFD"}
                  </button>
                </div>
              )}
              <button
                className={btn} style={{ background: "var(--text)", color: "var(--cream)" }} disabled={!!busy}
                onClick={() => act(`stage-${next.stage}`, { action: "stage", stage: next.stage, ...(next.stage === "shipped" && shipment.trim() ? { shipmentNumber: shipment.trim() } : {}) })}
              >
                {busy === `stage-${next.stage}` ? "מעדכן…" : `${next.label} · שליחת SMS`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Notes and details */}
      <div className="space-y-2">
        {open ? (
          <div className="flex gap-2 items-start">
            <textarea className={inputCls} style={inputStyle} rows={1} value={note} placeholder="הערה פנימית"
              onChange={(e) => setNote(e.target.value)} aria-label="הערה פנימית" />
            {note !== ex.note && (
              <button className={`${btn} border whitespace-nowrap`} style={{ borderColor: "var(--border)", color: "var(--text)" }} disabled={!!busy}
                onClick={() => act("note", { action: "details", note })}>שמור הערה</button>
            )}
          </div>
        ) : ex.note ? (
          <p className="text-sm" style={{ color: "var(--text)" }}><span style={{ color: "var(--text-muted)" }}>הערה: </span>{ex.note}</p>
        ) : null}

        {open && editingAddress && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl border" style={{ borderColor: "var(--border)" }}>
            {([
              ["customerName", "שם"], ["customerPhone", "טלפון"], ["address", "כתובת"],
              ["floor", "קומה"], ["apartment", "דירה"], ["city", "עיר"],
            ] as const).map(([k, label]) => (
              <label key={k} className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--text-muted)" }}>{label}</span>
                <input className={inputCls} style={inputStyle} value={addr[k]} onChange={(e) => setAddr((a) => ({ ...a, [k]: e.target.value }))} />
              </label>
            ))}
            <div className="col-span-full flex gap-2">
              <button className={btn} style={{ background: "var(--text)", color: "var(--cream)" }} disabled={!!busy}
                onClick={async () => { if (await act("address", { action: "details", ...addr })) setEditingAddress(false); }}>שמור פרטים</button>
              <button className={`${btn} border`} style={{ borderColor: "var(--border)", color: "var(--text)" }} onClick={() => setEditingAddress(false)}>ביטול</button>
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-sm font-medium" style={{ color: "var(--maroon)" }}>{error}</p>}
        {notice && <p role="status" className="text-sm font-medium" style={{ color: "#92400e" }}>{notice}</p>}

        {open && (
          <div className="flex gap-4 flex-wrap text-xs pt-1">
            {!editingAddress && (
              <button className="underline hover:opacity-70" style={{ color: "var(--text-muted)" }} onClick={() => setEditingAddress(true)}>עריכת פרטי משלוח</button>
            )}
            <button
              className="underline hover:opacity-70" style={{ color: "var(--maroon)" }} disabled={!!busy}
              onClick={() => setConfirm({
                message: notSent
                  ? "לבטל את קריאת ההחלפה? המוצר החדש עוד לא נשלח, אז הוא יחזור למלאי. הלקוח יקבל SMS על הביטול."
                  : "לבטל את קריאת ההחלפה? המוצר החדש כבר נשלח ללקוח, ולכן הוא לא יחזור למלאי. הלקוח יקבל SMS על הביטול.",
                label: "בטל קריאה", danger: true,
                run: () => act("cancel", { action: "cancel" }),
              })}
            >
              ביטול קריאת ההחלפה
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ExchangesPage() {
  const params = useSearchParams();
  const [exchanges, setExchanges] = useState<Exchange[] | null>(null);
  const [tab, setTab] = useState<typeof TABS[number]["key"]>("open");
  const [query, setQuery] = useState(params.get("q") ?? "");
  // A note on the notepad links here with ?q=<exchange id>; follow it even
  // when this page is already open
  const linkedQuery = params.get("q");
  useEffect(() => { if (linkedQuery) setQuery(linkedQuery); }, [linkedQuery]);
  const [creating, setCreating] = useState<null | { orderId: string | null }>(
    params.get("order") ? { orderId: params.get("order") } : null,
  );

  const load = useCallback(() => {
    fetch("/api/admin/exchanges").then((r) => r.json()).then((d) => setExchanges(Array.isArray(d) ? d : [])).catch(() => setExchanges([]));
  }, []);
  useEffect(load, [load]);

  const list = (exchanges ?? []).filter((e) => matches(e, query));
  const shown = query.trim() ? list : list.filter((e) => e.status === tab);

  return (
    <div>
      {creating && (
        <ExchangeCreator
          initialOrderId={creating.orderId}
          onClose={() => setCreating(null)}
          onCreated={() => { setCreating(null); setTab("open"); load(); }}
        />
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <h1 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>קריאות החלפה</h1>
        <button
          onClick={() => setCreating({ orderId: null })}
          className="px-4 py-2.5 rounded-xl text-sm font-bold transition-opacity hover:opacity-80"
          style={{ background: "var(--text)", color: "var(--cream)" }}
        >
          + קריאת החלפה חדשה
        </button>
      </div>
      <p className="text-sm mb-5" style={{ color: "var(--text-muted)" }}>
        נפרדות מההזמנות: לא נספרות בהזמנות, במכירות או באנליטיקס.
      </p>

      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="חיפוש לפי שם, טלפון, מספר החלפה או מספר הזמנה"
        className="w-full px-4 py-3 rounded-2xl border text-right text-sm outline-none mb-4"
        style={{ background: "var(--cream-dark)", borderColor: "var(--border)", color: "var(--text)" }}
      />

      {!query.trim() && (
        <div className="flex gap-1 p-1 rounded-2xl border mb-4 w-fit" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }} role="tablist">
          {TABS.map((t) => {
            const count = (exchanges ?? []).filter((e) => e.status === t.key).length;
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className="px-4 py-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-80"
                style={tab === t.key ? { background: "var(--text)", color: "var(--cream)" } : { color: "var(--text)" }}
              >
                {t.label}{count > 0 ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
      )}

      {exchanges === null ? (
        <p className="text-sm py-10 text-center" style={{ color: "var(--text-muted)" }}>טוען…</p>
      ) : shown.length === 0 ? (
        <p className="text-sm py-10 text-center" style={{ color: "var(--text-muted)" }}>
          {query.trim() ? "לא נמצאו קריאות החלפה" : tab === "open" ? "אין קריאות החלפה פתוחות" : "אין כאן קריאות עדיין"}
        </p>
      ) : (
        <div className="space-y-3">
          {shown.map((ex) => (
            <ExchangeCard
              key={ex.id}
              ex={ex}
              onChange={(updated) => setExchanges((prev) => (prev ?? []).map((e) => (e.id === updated.id ? { ...e, ...updated } : e)))}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ExchangesPage />
    </Suspense>
  );
}
