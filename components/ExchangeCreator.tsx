"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { notifyTasksChanged } from "@/lib/adminTasksClient";

/**
 * "קריאת החלפה חדשה": find the customer's original order, tick what they send
 * back, and pick the replacements. Saving takes the replacements out of stock
 * at once and texts the customer.
 */

interface FoundOrder {
  id: string;
  customerName: string;
  customerPhone: string;
  createdAt: string;
  total: number;
  items: { id: string; productId: string | null; name: string; image: string | null; color: string | null; size: string; quantity: number; free: number }[];
}

interface ProductOption {
  id: string;
  nameHe: string;
  active: boolean;
  stock: number;
  colors: { nameHe: string; stock: number; sizes: { size: string; stock: number }[] }[];
}

interface SendLine { key: string; productId: string; color: string; size: string; quantity: number }

const inputStyle = { background: "var(--cream)", borderColor: "var(--border)", color: "var(--text)" };
const inputCls = "w-full px-3 py-2 rounded-xl border outline-none text-sm text-right";
const shortId = (id: string) => id.slice(-6).toUpperCase();
const newKey = () => `l-${Date.now()}-${Math.random()}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs mb-1" style={{ color: "var(--text-muted)" }}>{label}</span>
      {children}
    </label>
  );
}

export default function ExchangeCreator({ initialOrderId, onClose, onCreated }: {
  initialOrderId?: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [query, setQuery] = useState(initialOrderId ?? "");
  const [results, setResults] = useState<FoundOrder[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [order, setOrder] = useState<FoundOrder | null>(null);
  const [returns, setReturns] = useState<Record<string, number>>({});
  const [sends, setSends] = useState<SendLine[]>([]);
  const [note, setNote] = useState("");
  const [products, setProducts] = useState<ProductOption[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/products?withStock=1")
      .then((r) => r.json())
      .then((data) => setProducts(Array.isArray(data) ? data : []))
      .catch(() => setProducts([]));
  }, []);

  // Escape closes, like the other admin dialogs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function search(q: string, autoPick = false) {
    if (q.trim().length < 4) { setResults([]); return; }
    setSearching(true);
    const data = await fetch(`/api/admin/exchanges/order?q=${encodeURIComponent(q.trim())}`).then((r) => r.json()).catch(() => []);
    const list: FoundOrder[] = Array.isArray(data) ? data : [];
    setResults(list);
    setSearching(false);
    if (autoPick && list.length === 1) pickOrder(list[0]);
  }

  // Opened from an order's details: that order is picked straight away
  useEffect(() => {
    if (initialOrderId) search(initialOrderId, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function pickOrder(o: FoundOrder) {
    setOrder(o);
    setReturns({});
    setSends([]);
    setError("");
  }

  const productMap = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const sortedProducts = useMemo(
    () => (products ?? []).slice().sort((a, b) => Number(b.active) - Number(a.active) || a.nameHe.localeCompare(b.nameHe, "he")),
    [products],
  );

  function toggleReturn(item: FoundOrder["items"][number], on: boolean) {
    setReturns((prev) => {
      const next = { ...prev };
      if (on) next[item.id] = 1; else delete next[item.id];
      return next;
    });
    if (on) {
      // Most exchanges are the same item in another size: start from it
      const product = item.productId ? productMap.get(item.productId) : undefined;
      if (product) {
        const color = product.colors.find((c) => c.nameHe === item.color) ?? product.colors[0];
        setSends((prev) => [...prev, { key: newKey(), productId: product.id, color: color?.nameHe ?? "", size: "", quantity: 1 }]);
      }
    }
  }

  function updateSend(key: string, patch: Partial<SendLine>) {
    setSends((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function stockOf(line: SendLine): number | null {
    const p = productMap.get(line.productId);
    if (!p) return null;
    if (p.colors.length === 0) return p.stock;
    const c = p.colors.find((x) => x.nameHe === line.color);
    if (!c) return null;
    if (c.sizes.length === 0) return c.stock;
    const s = c.sizes.find((x) => x.size === line.size);
    return s ? s.stock : null;
  }

  async function save() {
    if (!order) return;
    setError("");
    const returnList = Object.entries(returns).map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (returnList.length === 0) { setError("סמנו לפחות פריט אחד שהלקוח מחזיר"); return; }
    const sendList = sends.filter((l) => l.productId);
    if (sendList.length === 0) { setError("הוסיפו לפחות פריט חדש לשליחה"); return; }
    for (const l of sendList) {
      const p = productMap.get(l.productId);
      const c = p?.colors.find((x) => x.nameHe === l.color);
      if (p && p.colors.length > 0 && !c) { setError(`בחרו צבע ל${p.nameHe}`); return; }
      if (c && c.sizes.length > 0 && !l.size) { setError(`בחרו מידה ל${p!.nameHe}`); return; }
    }
    setSaving(true);
    const res = await fetch("/api/admin/exchanges", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: order.id, returns: returnList, sends: sendList, note }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setSaving(false);
    if (!res?.ok) { setError(data.error ?? "פתיחת קריאת ההחלפה נכשלה — נסו שוב"); return; }
    notifyTasksChanged();
    onCreated();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={() => !saving && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="קריאת החלפה חדשה"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border shadow-xl"
        style={{ background: "var(--cream)", borderColor: "var(--border)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <h2 className="font-extrabold text-lg" style={{ color: "var(--text)" }}>קריאת החלפה חדשה</h2>
          <button onClick={onClose} disabled={saving} className="p-1 hover:opacity-70" style={{ color: "var(--text-muted)" }} aria-label="סגור">
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. The original order */}
          <section>
            <h3 className="text-sm font-bold mb-2" style={{ color: "var(--text)" }}>1. ההזמנה המקורית</h3>
            {order ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
                <div className="text-sm" style={{ color: "var(--text)" }}>
                  <span className="font-bold">#{shortId(order.id)}</span> · {order.customerName} · {order.customerPhone}
                  <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                    {new Date(order.createdAt).toLocaleDateString("he-IL")} · ₪{order.total}
                  </span>
                </div>
                <button onClick={() => setOrder(null)} className="text-xs underline hover:opacity-70" style={{ color: "var(--text-muted)" }}>החלפה</button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    className={inputCls}
                    style={{ ...inputStyle, background: "var(--cream-dark)" }}
                    placeholder="מספר הזמנה (6 תווים) או טלפון"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") search(query); }}
                    autoFocus
                  />
                  <button
                    onClick={() => search(query)}
                    className="px-4 rounded-xl text-sm font-bold whitespace-nowrap hover:opacity-80"
                    style={{ background: "var(--text)", color: "var(--cream)" }}
                  >
                    {searching ? "מחפש…" : "חיפוש"}
                  </button>
                </div>
                {results && results.length === 0 && !searching && (
                  <p className="text-xs mt-2" style={{ color: "var(--text-muted)" }}>
                    לא נמצאה הזמנה מאושרת. חפשו לפי 6 התווים של מספר ההזמנה או לפי מספר הטלפון.
                  </p>
                )}
                {results && results.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {results.map((o) => (
                      <button
                        key={o.id}
                        onClick={() => pickOrder(o)}
                        className="w-full text-right px-4 py-2.5 rounded-xl border text-sm hover:opacity-80"
                        style={{ borderColor: "var(--border)", color: "var(--text)" }}
                      >
                        <span className="font-bold">#{shortId(o.id)}</span> · {o.customerName} · {new Date(o.createdAt).toLocaleDateString("he-IL")} · ₪{o.total}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          {order && (
            <>
              {/* 2. What comes back */}
              <section>
                <h3 className="text-sm font-bold mb-2" style={{ color: "var(--text)" }}>2. מה הלקוח מחזיר</h3>
                <div className="space-y-1.5">
                  {order.items.map((item) => {
                    const on = item.id in returns;
                    return (
                      <div key={item.id} className="flex items-center gap-3 px-3 py-2 rounded-xl border" style={{ borderColor: "var(--border)", opacity: item.free === 0 ? 0.5 : 1 }}>
                        <input
                          type="checkbox"
                          className="w-4 h-4 cursor-pointer"
                          checked={on}
                          disabled={item.free === 0}
                          onChange={(e) => toggleReturn(item, e.target.checked)}
                          aria-label={`מחזיר את ${item.name}`}
                        />
                        {item.image && <img src={item.image} alt="" className="w-10 h-10 rounded-lg object-cover" />}
                        <div className="flex-1 text-sm" style={{ color: "var(--text)" }}>
                          {item.name}
                          <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                            {[
                              item.color,
                              item.size && `מידה ${item.size}`,
                              `נקנו ${item.quantity}`,
                              item.free === 0 ? "כבר בקריאת החלפה אחרת" : item.free < item.quantity ? `נותרו להחזרה ${item.free}` : "",
                            ].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                        {on && item.free > 1 && (
                          <input
                            type="number" min={1} max={item.free} step={1} inputMode="numeric"
                            className="w-16 px-2 py-1.5 rounded-lg border text-sm text-center" style={inputStyle}
                            value={returns[item.id]}
                            onChange={(e) => setReturns((prev) => ({ ...prev, [item.id]: Math.max(1, Math.min(item.free, Math.floor(Number(e.target.value) || 1))) }))}
                            aria-label="כמות מוחזרת"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 3. What goes out */}
              <section>
                <h3 className="text-sm font-bold mb-1" style={{ color: "var(--text)" }}>3. מה נשלח ללקוח</h3>
                <p className="text-xs mb-2" style={{ color: "var(--text-muted)" }}>המוצרים האלה יורדים מהמלאי ברגע שפותחים את הקריאה.</p>
                <div className="space-y-2">
                  {sends.map((line) => {
                    const p = productMap.get(line.productId);
                    const color = p?.colors.find((c) => c.nameHe === line.color);
                    const sizes = color?.sizes ?? [];
                    const left = stockOf(line);
                    return (
                      <div key={line.key} className="p-3 rounded-xl border space-y-2" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
                        <div className="flex gap-2 items-end">
                          <div className="flex-1">
                            <Field label="מוצר">
                              <select className={inputCls} style={inputStyle} value={line.productId}
                                onChange={(e) => {
                                  const np = productMap.get(e.target.value);
                                  updateSend(line.key, { productId: e.target.value, color: np?.colors[0]?.nameHe ?? "", size: "" });
                                }}>
                                <option value="">בחרו מוצר</option>
                                {sortedProducts.map((o) => <option key={o.id} value={o.id}>{o.nameHe}{o.active ? "" : " (לא פעיל)"}</option>)}
                              </select>
                            </Field>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSends((prev) => prev.filter((l) => l.key !== line.key))}
                            className="p-2 rounded-xl hover:opacity-70" style={{ color: "var(--maroon)" }}
                            aria-label="הסר פריט" title="הסר פריט"
                          >
                            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                          </button>
                        </div>
                        {p && (
                          <div className="grid grid-cols-3 gap-2">
                            <Field label="צבע">
                              {p.colors.length > 0 ? (
                                <select className={inputCls} style={inputStyle} value={line.color} onChange={(e) => updateSend(line.key, { color: e.target.value, size: "" })}>
                                  {!color && <option value="">בחרו צבע</option>}
                                  {p.colors.map((c) => <option key={c.nameHe} value={c.nameHe}>{c.nameHe}</option>)}
                                </select>
                              ) : <p className="text-sm py-2" style={{ color: "var(--text-muted)" }}>—</p>}
                            </Field>
                            <Field label="מידה">
                              {sizes.length > 0 ? (
                                <select className={inputCls} style={inputStyle} value={line.size} onChange={(e) => updateSend(line.key, { size: e.target.value })}>
                                  <option value="">בחרו מידה</option>
                                  {sizes.map((s) => <option key={s.size} value={s.size} disabled={s.stock <= 0}>{s.size} (במלאי {s.stock})</option>)}
                                </select>
                              ) : (
                                <input className={inputCls} style={inputStyle} value={line.size} onChange={(e) => updateSend(line.key, { size: e.target.value })} />
                              )}
                            </Field>
                            <Field label="כמות">
                              <input className={inputCls} style={inputStyle} type="number" min={1} max={100} step={1} inputMode="numeric" value={line.quantity}
                                onChange={(e) => updateSend(line.key, { quantity: Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))) })} />
                            </Field>
                          </div>
                        )}
                        {left !== null && line.quantity > left && (
                          <p className="text-xs" style={{ color: "var(--maroon)" }}>
                            {left <= 0 ? "אין מלאי לפריט הזה" : `במלאי נותרו רק ${left}`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSends((prev) => [...prev, { key: newKey(), productId: "", color: "", size: "", quantity: 1 }])}
                    className="px-3 py-2 rounded-xl border text-sm font-bold hover:opacity-80"
                    style={{ borderColor: "var(--border)", color: "var(--text)" }}
                  >
                    + הוסף פריט
                  </button>
                </div>
              </section>

              <section>
                <Field label="הערה פנימית (לא נשלחת ללקוח)">
                  <textarea className={inputCls} style={{ ...inputStyle, background: "var(--cream-dark)" }} rows={2} value={note}
                    onChange={(e) => setNote(e.target.value)} placeholder="למשל: הפרש מחיר, מה סוכם עם הלקוח" />
                </Field>
              </section>
            </>
          )}
        </div>

        <div className="px-5 py-4 border-t space-y-2" style={{ borderColor: "var(--border)" }}>
          {error && <p role="alert" className="text-sm font-medium" style={{ color: "var(--maroon)" }}>{error}</p>}
          <div className="flex gap-2">
            <button onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-xl border text-sm font-bold hover:opacity-80"
              style={{ borderColor: "var(--border)", color: "var(--text)" }}>ביטול</button>
            <button onClick={save} disabled={saving || !order} className="flex-1 py-2.5 rounded-xl text-sm font-bold hover:opacity-80 disabled:opacity-50"
              style={{ background: "var(--text)", color: "var(--cream)" }}>
              {saving ? "פותח…" : "פתח קריאת החלפה"}
            </button>
          </div>
          {order && <p className="text-xs" style={{ color: "var(--text-muted)" }}>בפתיחה הלקוח יקבל SMS, והמוצרים החדשים יירדו מהמלאי.</p>}
        </div>
      </div>
    </div>
  );
}
