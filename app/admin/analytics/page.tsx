import Link from "next/link";
import { getAnalytics, RANGE_DAYS, type RangeDays, type Source, type Headline } from "@/lib/analytics";

export const dynamic = "force-dynamic";
export const metadata = { title: "אנליטיקס", robots: { index: false, follow: false } };

const SOURCE_LABEL: Record<Source, string> = {
  meta: "מטא (פייסבוק / אינסטגרם)",
  google: "גוגל",
  organic: "אורגני (אתרים ואפליקציות אחרים)",
  direct: "ישיר",
};
const PAGE_LABEL: Record<string, string> = {
  home: "עמוד הבית", product: "עמודי מוצר", cart: "סל הקניות", checkout: "קופה", order: "אישור הזמנה", info: "עמודי מידע",
  "/api/payment": "מעבר לעמוד התשלום", "/api/payment/notify": "חזרה מעמוד התשלום",
};
const ISSUE_LABEL: Record<string, string> = {
  server_error: "הדף לא נטען (שגיאת שרת)",
  client_error: "תקלה בדפדפן של הגולש",
  checkout_error: "תקלה בקופה",
  payment_issue: "בעיה בתשלום",
  not_found: "קישור שבור (404)",
};
const CHANGE_LABEL: Record<string, string> = {
  price: "מחיר", product: "מוצר", collection: "קטגוריה", promotion: "מבצע", shipping: "משלוח", design: "עיצוב", store: "החנות",
};
const RANGE_LABEL: Record<RangeDays, string> = { 7: "7 ימים", 30: "30 יום", 90: "90 יום" };

const num = (v: number) => Math.round(v).toLocaleString("he-IL");
const ils = (v: number | null) => (v == null ? "—" : `₪${Math.round(v).toLocaleString("he-IL")}`);
const pct = (v: number | null, digits = 1) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);
const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const dateTime = (d: Date) => d.toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const date = (d: Date) => d.toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric" });
const shortDay = (iso: string) => { const [, m, d] = iso.split("-"); return `${Number(d)}.${Number(m)}`; };
/** A page kind's name; an address with no name stays left-to-right so its slashes read right. */
const pageLabel = (kind: string): React.ReactNode => PAGE_LABEL[kind] ?? <span dir="ltr">{kind}</span>;

const BAR = "var(--text)";
const MUTED = "var(--text-muted)";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const requested = Number((await searchParams).days);
  const days: RangeDays = (RANGE_DAYS as readonly number[]).includes(requested) ? (requested as RangeDays) : 7;
  const a = await getAnalytics(days);
  const { current, before } = a;
  const trackingStartedInRange = !a.trackingSince || a.trackingSince > a.from;
  const issuesLogged = a.issues.events.reduce((s, e) => s + e.count, 0);

  return (
    <div className="max-w-5xl" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-2">
        <div>
          <h1 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>אנליטיקס</h1>
          <p className="text-sm mt-1" style={{ color: MUTED }}>
            {date(a.from)} – {date(a.to)} · בהשוואה ל-{RANGE_LABEL[days]} שלפני
          </p>
        </div>
        <nav aria-label="טווח תאריכים" className="flex gap-1 p-1 rounded-xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
          {RANGE_DAYS.map((d) => (
            <Link
              key={d}
              href={`/admin/analytics?days=${d}`}
              aria-current={d === days ? "page" : undefined}
              className="px-4 py-1.5 rounded-lg text-sm font-medium transition-opacity hover:opacity-80"
              style={d === days ? { background: "var(--text)", color: "var(--cream)" } : { color: "var(--text)" }}
            >
              {RANGE_LABEL[d]}
            </Link>
          ))}
        </nav>
      </div>

      {trackingStartedInRange && (
        <p className="text-sm rounded-xl px-4 py-3 mb-6" style={{ background: "#eaf0f7", color: "#1F3A5F" }}>
          {a.trackingSince
            ? `מדידת התנועה באתר התחילה ב-${date(a.trackingSince)}. כניסות, מקורות, מכשירים, אחוזי המרה ומהירות נספרים רק מאז. הזמנות, מכירות, מלאי וקופונים כוללים את כל התקופה.`
            : "מדידת התנועה באתר עוד לא קלטה כניסות. הזמנות, מכירות, מלאי וקופונים כבר מוצגים."}
        </p>
      )}

      {/* ── Headline ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8 mt-4">
        <Kpi label="כניסות לאתר" value={num(current.visits)} delta={change(current.visits, before.visits)} />
        <Kpi label="הזמנות" value={num(current.orders)} delta={change(current.orders, before.orders)} />
        <Kpi label="הכנסות" value={ils(current.revenue)} delta={change(current.revenue, before.revenue)} />
        <Kpi label="אחוז המרה" value={pct(current.conversion, 2)} delta={rateChange(current, before, "conversion")} />
      </div>

      {/* 1. Traffic */}
      <Section n={1} title="תנועה" note="כניסה = ביקור אחד באתר; אחרי 30 דקות בלי פעילות, חזרה נספרת ככניסה חדשה.">
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <p className="text-sm mb-3" style={{ color: MUTED }}>
              {num(current.visits)} כניסות של {num(current.visitors)} גולשים שונים
            </p>
            <Bars
              rows={(Object.keys(SOURCE_LABEL) as Source[]).map((s) => ({
                label: SOURCE_LABEL[s],
                value: a.traffic.bySource[s],
                text: `${num(a.traffic.bySource[s])} · ${pct(share(a.traffic.bySource[s], current.visits), 0)}`,
              }))}
            />
          </div>
          <div>
            <p className="text-sm mb-3" style={{ color: MUTED }}>כניסות ביום</p>
            <DailyChart daily={a.traffic.daily} />
          </div>
        </div>
        {a.traffic.details.length > 0 && (
          <Table
            className="mt-6"
            caption="פירוט המקורות (utm_source / utm_medium או האתר המפנה)"
            head={["מקור", "פירוט", "כניסות"]}
            rows={a.traffic.details.map((d) => [SOURCE_LABEL[d.source], <span key="d" dir="ltr">{d.detail}</span>, num(d.visits)])}
          />
        )}
      </Section>

      {/* 2. Funnel */}
      <Section n={2} title="משפך המכירה" note="כמה כניסות הגיעו לכל שלב. האחוז הקטן הוא המעבר מהשלב הקודם.">
        <Funnel
          steps={[
            { label: "כניסות", value: a.funnel.visits },
            { label: "צפו במוצר", value: a.funnel.viewedProduct },
            { label: "הוסיפו לסל", value: a.funnel.addedToCart },
            { label: "התחילו תשלום", value: a.funnel.startedCheckout },
            { label: "רכשו", value: a.funnel.purchased },
          ]}
        />
      </Section>

      {/* 3. Sales */}
      <Section n={3} title="מכירות" note="הזמנות ששולמו, לפי תאריך ההזמנה. הסכומים כוללים משלוח.">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
          <Kpi label="מספר הזמנות" value={num(current.orders)} delta={change(current.orders, before.orders)} />
          <Kpi label="סך ההכנסות" value={ils(current.revenue)} delta={change(current.revenue, before.revenue)} />
          <Kpi label="שווי הזמנה ממוצע" value={ils(current.aov)} delta={current.aov != null && before.aov ? change(current.aov, before.aov) : null} />
        </div>
        <Table
          caption="הכנסות לפי מקור הכניסה שממנה הגיעה ההזמנה"
          head={["מקור", "הזמנות", "הכנסות"]}
          rows={a.revenueBySource.map((r) => [SOURCE_LABEL[r.source], num(r.orders), ils(r.revenue)])}
          foot={a.untrackedOrders > 0 ? `${num(a.untrackedOrders)} הזמנות בטווח קדמו למדידת התנועה, ולכן אין להן מקור.` : undefined}
        />
      </Section>

      {/* 4. Conversion */}
      <Section n={4} title="אחוז המרה" note="הזמנות ששולמו מתוך הכניסות לאתר.">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Kpi label="כללי" value={pct(current.conversion, 2)} sub={`${num(current.visits)} כניסות`} delta={rateChange(current, before, "conversion")} />
          <Kpi label="מובייל" value={pct(current.conversionMobile, 2)} sub={`${num(current.visitsMobile)} כניסות`} delta={rateChange(current, before, "conversionMobile")} />
          <Kpi label="דסקטופ" value={pct(current.conversionDesktop, 2)} sub={`${num(current.visitsDesktop)} כניסות`} delta={rateChange(current, before, "conversionDesktop")} />
        </div>
      </Section>

      {/* 5. Abandoned carts */}
      <Section n={5} title="עגלות נטושות" note="לא נספרות עגלות מהשעה האחרונה, ולא עגלות של מי שקנה אחר כך.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Kpi
            label="עגלות שננטשו"
            value={num(a.abandoned.carts)}
            sub={`בשווי ${ils(a.abandoned.cartsAmount)} · ${num(a.abandoned.reachedCheckout)} מהן הגיעו לקופה`}
          />
          <Kpi
            label="הזמנות שלא שולמו"
            value={num(a.abandoned.checkouts)}
            sub={`בשווי ${ils(a.abandoned.checkoutsAmount)} · מילאו פרטים ועברו לתשלום, ולא שילמו`}
          />
        </div>
      </Section>

      {/* 6. Products */}
      <Section n={6} title="מוצרים">
        <div className="grid md:grid-cols-2 gap-6">
          <Table
            caption="הנמכרים ביותר"
            head={["מוצר", "יחידות", "הכנסות"]}
            rows={a.bestSellers.map((p) => [p.name, num(p.units), ils(p.revenue)])}
            empty="אין מכירות בטווח הזה"
          />
          <Table
            caption="הרבה צפיות, מעט קניות"
            head={["מוצר", "צפיות", "לסל", "נקנו"]}
            rows={a.viewedNotBought.map((p) => [p.name, num(p.views), num(p.carts), num(p.units)])}
            empty="אין מוצר שבולט בצפיות בלי קניות"
            foot="מוצרים עם 5 צפיות ומעלה שאחוז הקנייה שלהם נמוך מזה של החנות."
          />
        </div>
      </Section>

      {/* 7. Stock */}
      <Section n={7} title="מלאי" note="מצב נוכחי, במוצרים שמוצגים באתר: אזלו, או 3 יחידות ומטה.">
        <Table
          head={["מוצר", "צבע · מידה", "במלאי"]}
          rows={a.stock.map((s) => [
            s.name,
            s.variant || "—",
            <span key="u" style={{ color: s.units <= 0 ? "var(--maroon)" : "var(--text)", fontWeight: 700 }}>
              {s.units <= 0 ? "אזל" : `${num(s.units)} נותרו`}
            </span>,
          ])}
          empty="אין מוצרים שאזלו או עומדים להיגמר"
        />
      </Section>

      {/* 8. Coupons */}
      <Section n={8} title="קופונים" note="קודי הנחה בהזמנות ששולמו, כולל קודים של משפיענים.">
        <Table
          head={["קוד", "שימושים", "הכנסות מההזמנות"]}
          rows={a.coupons.map((c) => [<span key="c" dir="ltr" className="font-mono">{c.code}</span>, num(c.uses), ils(c.revenue)])}
          empty="לא נעשה שימוש בקופונים בטווח הזה"
        />
      </Section>

      {/* 9. Issues */}
      <Section n={9} title="תקלות" note="נפילה מלאה של האתר לא נמדדת כאן: כשהאתר למטה, אין מי שירשום אותה.">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
          <Kpi label="תקלות שנרשמו" value={num(issuesLogged)} sub="פירוט בטבלה למטה" />
          <Kpi label="תשלומים שנכשלו" value={num(a.issues.failedPayments)} sub="התשלום נדחה או בוטל בעמוד התשלום" />
          <Kpi label="תשלומים תקועים" value={num(a.issues.stuckPayments)} sub="עברו לתשלום ולא חזרו, יותר משעה" />
        </div>
        <Table
          caption="תקלות שנרשמו"
          head={["סוג", "איפה", "פירוט", "פעמים", "אחרונה"]}
          rows={a.issues.events.map((e) => [
            ISSUE_LABEL[e.type] ?? e.type,
            e.type === "not_found" ? <span key="p" dir="ltr">{e.page}</span> : pageLabel(e.page),
            e.type === "not_found" ? (e.message ? `הגיעו מ-${e.message}` : "") : e.message,
            num(e.count),
            <span key="t" className="whitespace-nowrap">{dateTime(e.last)}</span>,
          ])}
          empty="לא נרשמו תקלות בטווח הזה"
        />
        <Table
          className="mt-6"
          caption="מהירות טעינה (הזמן עד שהתוכן הראשי מופיע)"
          head={["עמוד", "טעינות", "ל-75% מהגולשים תוך", "איטיות"]}
          rows={a.issues.speed.map((s) => [
            pageLabel(s.page),
            num(s.loads),
            <span key="t" style={{ color: s.p75 != null && s.p75 > a.issues.slowThresholdMs ? "var(--maroon)" : "var(--text)", fontWeight: 700 }}>
              {s.p75 == null ? "—" : `${(s.p75 / 1000).toFixed(1)} שנ׳`}
            </span>,
            `${num(s.slow)} (${pct(share(s.slow, s.loads), 0)})`,
          ])}
          empty="אין עדיין מדידות מהירות"
          foot={`טעינה "איטית" = יותר מ-${a.issues.slowThresholdMs / 1000} שניות. נמדד בעמוד הראשון של כל כניסה.`}
        />
      </Section>

      {/* 10. Changes */}
      <Section n={10} title="שינויים באתר" note="מחירים, מוצרים וקטגוריות, מבצעים, משלוחים ועיצוב, כפי שנשמרו בניהול האתר.">
        {a.changes.length === 0 ? (
          <p className="text-sm" style={{ color: MUTED }}>לא נרשמו שינויים בטווח הזה</p>
        ) : (
          <ul className="flex flex-col divide-y" style={{ borderColor: "var(--border)" }}>
            {a.changes.map((c) => (
              <li key={c.id} className="flex items-baseline gap-3 py-2.5 text-sm">
                <span className="shrink-0 w-24 tabular-nums" style={{ color: MUTED }}>{dateTime(c.at)}</span>
                <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: "var(--cream)", color: "var(--text)" }}>
                  {CHANGE_LABEL[c.kind] ?? c.kind}
                </span>
                <span style={{ color: "var(--text)" }}>{c.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ── Comparisons ──────────────────────────────────────────────────────────

type Delta = { text: string; up: boolean } | null;

function change(cur: number, prev: number): Delta {
  if (!prev) return null;
  const d = (cur - prev) / prev;
  if (Math.abs(d) < 0.005) return { text: "ללא שינוי", up: true };
  return { text: `${d > 0 ? "+" : ""}${(d * 100).toFixed(0)}%`, up: d > 0 };
}

/** A rate's change in percentage points, which reads truer than a percent of a percent. */
function rateChange(cur: Headline, prev: Headline, key: "conversion" | "conversionMobile" | "conversionDesktop"): Delta {
  const a = cur[key], b = prev[key];
  if (a == null || b == null) return null;
  const d = (a - b) * 100;
  if (Math.abs(d) < 0.005) return { text: "ללא שינוי", up: true };
  return { text: `${d > 0 ? "+" : ""}${d.toFixed(2)} נק׳`, up: d > 0 };
}

// ── Building blocks ──────────────────────────────────────────────────────

function Section({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border p-5 md:p-6 mb-6" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }} aria-labelledby={`s${n}`}>
      <h2 id={`s${n}`} className="font-bold text-lg" style={{ color: "var(--text)" }}>
        <span className="tabular-nums" style={{ color: MUTED }}>{n}. </span>{title}
      </h2>
      {note && <p className="text-xs mt-1" style={{ color: MUTED }}>{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Kpi({ label, value, sub, delta }: { label: string; value: string; sub?: string; delta?: Delta }) {
  return (
    <div className="rounded-xl border px-4 py-3" style={{ borderColor: "var(--border)", background: "var(--cream)" }}>
      <p className="text-xs font-medium" style={{ color: MUTED }}>{label}</p>
      <p className="text-2xl font-extrabold mt-1 tabular-nums" style={{ color: "var(--text)" }}>{value}</p>
      {delta && (
        <p className="text-xs font-bold mt-0.5" style={{ color: delta.up ? "var(--green)" : "var(--maroon)" }}>
          <span aria-hidden>{delta.up ? "▲" : "▼"} </span>{delta.text}
          <span className="font-normal" style={{ color: MUTED }}> מהתקופה הקודמת</span>
        </p>
      )}
      {sub && <p className="text-xs mt-1" style={{ color: MUTED }}>{sub}</p>}
    </div>
  );
}

/** Horizontal bars, one series: the value is written beside each bar. */
function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex justify-between text-sm mb-1">
            <span style={{ color: "var(--text)" }}>{r.label}</span>
            <span className="tabular-nums font-bold" style={{ color: "var(--text)" }}>{r.text}</span>
          </div>
          <div className="h-2 rounded-full" style={{ background: "var(--cream)" }}>
            <div className="h-2 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: BAR, minWidth: r.value > 0 ? 4 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const top = Math.max(1, steps[0]?.value ?? 0);
  return (
    <ol className="flex flex-col gap-3">
      {steps.map((s, i) => {
        const fromPrev = i > 0 ? share(s.value, steps[i - 1].value) : null;
        return (
          <li key={s.label} className="grid grid-cols-[5.5rem_1fr_auto] sm:grid-cols-[7rem_1fr_7rem] items-center gap-2 sm:gap-3">
            <span className="text-sm" style={{ color: "var(--text)" }}>{s.label}</span>
            <div className="h-6 rounded-md" style={{ background: "var(--cream)" }}>
              <div className="h-6 rounded-md" style={{ width: `${(s.value / top) * 100}%`, background: BAR, minWidth: s.value > 0 ? 4 : 0 }} />
            </div>
            <span className="text-sm tabular-nums font-bold text-left whitespace-nowrap" style={{ color: "var(--text)" }}>
              {num(s.value)}
              {fromPrev != null && <span className="font-normal text-xs" style={{ color: MUTED }}> ({pct(fromPrev, 0)})</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Visits per day, oldest on the right (RTL). Each bar's tooltip has its date and count. */
function DailyChart({ daily }: { daily: { day: string; visits: number }[] }) {
  const max = Math.max(1, ...daily.map((d) => d.visits));
  const labelEvery = daily.length > 31 ? 14 : daily.length > 7 ? 5 : 1;
  return (
    <figure>
      <div className="flex items-end gap-[2px] h-36 border-b" style={{ borderColor: "var(--border)" }} role="img"
        aria-label={`כניסות ביום: ${daily.map((d) => `${shortDay(d.day)} ${d.visits}`).join(", ")}`}>
        {daily.map((d) => (
          <div key={d.day} className="flex-1 h-full flex items-end group relative" title={`${shortDay(d.day)}: ${num(d.visits)} כניסות`}>
            <div className="w-full rounded-t" style={{ height: `${(d.visits / max) * 100}%`, background: BAR, minHeight: d.visits > 0 ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {daily.map((d, i) => (
          <span key={d.day} className="flex-1 text-[10px] text-center tabular-nums" style={{ color: MUTED }}>
            {(daily.length - 1 - i) % labelEvery === 0 ? shortDay(d.day) : ""}
          </span>
        ))}
      </div>
      <figcaption className="text-xs mt-1" style={{ color: MUTED }}>שיא: {num(max)} כניסות ביום</figcaption>
    </figure>
  );
}

function Table({ caption, head, rows, empty, foot, className = "" }: {
  caption?: string; head: string[]; rows: React.ReactNode[][]; empty?: string; foot?: string; className?: string;
}) {
  return (
    <div className={className}>
      {caption && <p className="text-sm font-bold mb-2" style={{ color: "var(--text)" }}>{caption}</p>}
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: MUTED }}>{empty ?? "אין נתונים"}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--border)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "var(--cream)" }}>
                {head.map((h) => <th key={h} className="text-right font-medium px-3 py-2 whitespace-nowrap" style={{ color: MUTED }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t" style={{ borderColor: "var(--border)" }}>
                  {r.map((cell, j) => <td key={j} className={`px-3 py-2 ${j > 0 ? "tabular-nums" : ""}`} style={{ color: "var(--text)" }}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {foot && <p className="text-xs mt-2" style={{ color: MUTED }}>{foot}</p>}
    </div>
  );
}
