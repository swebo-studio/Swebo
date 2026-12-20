import Link from "next/link";
import { getAnalytics, RANGE_DAYS, type RangeDays, type Headline } from "@/lib/analytics";
import { CHANNELS, CHANNEL_LABEL_LONG as CHANNEL } from "@/lib/channel";

export const dynamic = "force-dynamic";
export const metadata = { title: "אנליטיקס", robots: { index: false, follow: false } };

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

const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "short" });
const time = (d: Date) => d.toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" });

const BAR = "var(--text)";
const MUTED = "var(--text-muted)";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const requested = Number((await searchParams).days);
  const days: RangeDays = (RANGE_DAYS as readonly number[]).includes(requested) ? (requested as RangeDays) : 7;
  const a = await getAnalytics(days);
  const { current, before } = a;
  const trackingStartedInRange = !a.trackingSince || a.trackingSince > a.from;
  const issuesLogged = a.issues.events.reduce((s, e) => s + e.count, 0);
  // Visits can be compared only when tracking already ran through the whole previous period
  const visitsComparable = a.trackingSince != null && a.trackingSince <= a.previous.from;
  const noVisitCompare = a.trackingSince
    ? `אין השוואה לתקופה הקודמת: הכניסות נמדדות רק מ-${date(a.trackingSince)}`
    : "אין השוואה לתקופה הקודמת";
  const visitsCompare = visitsComparable ? countCompare(current.visits, before.visits, num) : noVisitCompare;
  const convCompare = (key: RateKey) => (visitsComparable ? rateCompare(current[key], before[key]) : noVisitCompare);
  const ordersCompare = countCompare(current.orders, before.orders, num);
  const revenueCompare = countCompare(current.revenue, before.revenue, ils);

  return (
    <div className="max-w-5xl" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-2">
        <div>
          <h1 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>אנליטיקס</h1>
          <p className="text-sm mt-1" style={{ color: MUTED }}>
            {date(a.from)} – {date(a.to)}, עד השעה {time(a.to)} · ההשוואה: {date(a.previous.from)} – {date(a.previous.to)}, עד אותה שעה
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
        <Kpi label="כניסות לאתר" value={num(current.visits)} sub={`${num(current.visitors)} גולשים שונים`} compare={visitsCompare} />
        <Kpi label="הזמנות ששולמו" value={num(current.orders)} compare={ordersCompare} />
        <Kpi label="הכנסות" value={ils(current.revenue)} compare={revenueCompare} />
        <Kpi label="אחוז המרה" value={pct(current.conversion, 2)} sub={`${num(current.trackedOrders)} הזמנות מתוך ${num(current.visits)} כניסות`} compare={convCompare("conversion")} />
      </div>

      {/* 1. Traffic */}
      <Section n={1} title="תנועה" note="כניסה = ביקור אחד באתר; אחרי 30 דקות בלי פעילות, חזרה נספרת ככניסה חדשה. 'מטא · מודעות ממומנות' = קישורים שמטא מתייגת כממומנים (paid); כל שאר הקישורים מפייסבוק ואינסטגרם נספרים כלא ממומנים.">
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <p className="text-sm mb-3" style={{ color: MUTED }}>
              {num(current.visits)} כניסות של {num(current.visitors)} גולשים שונים
            </p>
            <Bars
              rows={CHANNELS.map((c) => ({
                label: CHANNEL[c],
                value: a.traffic.byChannel[c],
                text: `${num(a.traffic.byChannel[c])} כניסות · ${pct(share(a.traffic.byChannel[c], current.visits), 0)} מכלל הכניסות`,
              }))}
            />
          </div>
          <div>
            <DailyChart daily={a.traffic.daily} trackingSince={a.trackingSince} />
          </div>
        </div>
        {a.traffic.details.length > 0 && (
          <Table
            className="mt-6"
            caption="פירוט המקורות (utm_source / utm_medium או האתר המפנה)"
            head={["מקור", "פירוט", "כניסות"]}
            rows={a.traffic.details.map((d) => [CHANNEL[d.channel], <span key="d" dir="ltr">{d.detail}</span>, num(d.visits)])}
          />
        )}
      </Section>

      {/* 2. Funnel */}
      <Section n={2} title="משפך המכירה" note="כמה כניסות הגיעו לכל שלב. כניסה שהגיעה לשלב מתקדם נספרת גם בשלבים שלפניו (למשל מי שחזר עם סל שמור מביקור קודם ועבר ישר לתשלום).">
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
          <Kpi label="מספר הזמנות" value={num(current.orders)} compare={ordersCompare} />
          <Kpi label="סך ההכנסות" value={ils(current.revenue)} compare={revenueCompare} />
          <Kpi
            label="שווי הזמנה ממוצע"
            value={ils(current.aov)}
            sub={current.orders > 0 ? `${ils(current.revenue)} ÷ ${num(current.orders)} הזמנות` : undefined}
            compare={before.aov == null ? "אין הזמנות בתקופה הקודמת להשוואה" : countCompare(current.aov ?? 0, before.aov, ils)}
          />
        </div>
        <Table
          caption="מכירות לפי מקור הכניסה שממנה הגיעה ההזמנה"
          head={["מקור", "כניסות", "הזמנות", "אחוז המרה", "הכנסות"]}
          rows={a.byChannel.map((r) => [
            CHANNEL[r.channel],
            num(r.visits),
            num(r.orders),
            r.conversion == null ? "—" : `${pct(r.conversion, 2)} (${num(r.orders)} מתוך ${num(r.visits)})`,
            ils(r.revenue),
          ])}
          foot={[
            a.untrackedOrders > 0 ? `${num(a.untrackedOrders)} הזמנות בטווח קדמו למדידת התנועה, ולכן אין להן מקור ואינן בטבלה.` : "",
            a.manualOrders > 0 ? `${num(a.manualOrders)} הזמנות ידניות (שהוזנו בלוח הבקרה) לא הגיעו מכניסה לאתר, ולכן אינן בטבלה.` : "",
          ].filter(Boolean).join(" ") || undefined}
        />
        <MetaCountNote />
        <Table
          className="mt-4"
          caption={`הזמנות ממודעות מטא: ${num(a.metaAdOrders.length)} הזמנות · ${ils(a.metaAdOrders.reduce((s, o) => s + o.total, 0))}`}
          head={["תאריך", "הזמנה", "מוצרים", "פריטים", "סכום", "תיוג הקישור"]}
          rows={a.metaAdOrders.map((o) => [
            <span key="t" className="whitespace-nowrap">{dateTime(o.at)}</span>,
            <span key="r" dir="ltr" className="font-mono">{o.ref}</span>,
            o.products,
            num(o.items),
            ils(o.total),
            <span key="g" dir="ltr">{o.tags}</span>,
          ])}
          empty="אין בטווח הזה הזמנות שהגיעו ממודעה ממומנת של מטא"
          foot="הזמנה נספרת כאן כשהלקוח הגיע מקישור של מודעה (מתויג paid) וקנה באותה כניסה."
        />
      </Section>

      {/* 4. Conversion */}
      <Section n={4} title="אחוז המרה" note="אחוז הכניסות שהסתיימו בהזמנה ששולמה. נספרות רק הזמנות מכניסות שנמדדו.">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Kpi label="כללי" value={pct(current.conversion, 2)} sub={`${num(current.trackedOrders)} הזמנות מתוך ${num(current.visits)} כניסות`} compare={convCompare("conversion")} />
          <Kpi label="מובייל" value={pct(current.conversionMobile, 2)} sub={`${num(current.trackedOrdersMobile)} הזמנות מתוך ${num(current.visitsMobile)} כניסות`} compare={convCompare("conversionMobile")} />
          <Kpi label="מחשב" value={pct(current.conversionDesktop, 2)} sub={`${num(current.trackedOrdersDesktop)} הזמנות מתוך ${num(current.visitsDesktop)} כניסות`} compare={convCompare("conversionDesktop")} />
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
          head={["עמוד", "טעינות", "75% מהטעינות הסתיימו תוך", `איטיות (מעל ${a.issues.slowThresholdMs / 1000} שנ׳)`]}
          rows={a.issues.speed.map((s) => [
            pageLabel(s.page),
            num(s.loads),
            <span key="t" style={{ color: s.p75 != null && s.p75 > a.issues.slowThresholdMs ? "var(--maroon)" : "var(--text)", fontWeight: 700 }}>
              {s.p75 == null ? "—" : `${(s.p75 / 1000).toFixed(1)} שנ׳`}
            </span>,
            `${num(s.slow)} מתוך ${num(s.loads)} (${pct(share(s.slow, s.loads), 0)})`,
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

type RateKey = "conversion" | "conversionMobile" | "conversionDesktop";
/** A comparison with the previous period: always names the number it compares with. */
type Compare = { change?: string; up?: boolean; against: string } | string;

function countCompare(cur: number, prev: number, fmt: (v: number) => string): Compare {
  const against = `לעומת ${fmt(prev)} בתקופה הקודמת`;
  if (!prev) return { against };
  const d = (cur - prev) / prev;
  if (Math.abs(d) < 0.005) return { change: "ללא שינוי", against };
  return { change: `${d > 0 ? "+" : ""}${(d * 100).toFixed(0)}%`, up: d > 0, against };
}

function rateCompare(cur: number | null, prev: number | null): Compare {
  if (prev == null) return "אין כניסות בתקופה הקודמת להשוואה";
  const against = `לעומת ${pct(prev, 2)} בתקופה הקודמת`;
  if (cur == null || Math.abs(cur - prev) < 0.00005) return { change: "ללא שינוי", against };
  return { change: cur > prev ? "עלייה" : "ירידה", up: cur > prev, against };
}

// ── Building blocks ──────────────────────────────────────────────────────

/** Why Meta Ads Manager reports more purchases than the table under it. */
function MetaCountNote() {
  return (
    <aside role="note" className="mt-6 rounded-xl border px-4 py-3 text-sm leading-relaxed" style={{ borderColor: "var(--border)", background: "var(--cream)", color: "var(--text)" }}>
      <p className="font-bold">למה מנהל המודעות של מטא מראה יותר רכישות מהטבלה כאן?</p>
      <p className="mt-1">שני המספרים נכונים, אבל הם סופרים דברים שונים:</p>
      <ul className="mt-2 space-y-1.5 list-disc ps-5">
        <li><b>כאן</b> נספרת הזמנה רק כשהלקוח לחץ על מודעה וקנה באותה כניסה. זה המספר המינימלי.</li>
        <li><b>מטא</b> סופר כברירת מחדל כל רכישה עד 7 ימים אחרי לחיצה על מודעה, או עד יום אחרי שהלקוח רק ראה את המודעה, גם בלי ללחוץ עליה.</li>
        <li>מטא מזהה את הלקוח גם כשעבר מהדפדפן של אינסטגרם לספארי או למכשיר אחר. האתר רואה אותו כמבקר חדש, ולכן ההזמנה נספרת כאן לפי המקור של הכניסה החדשה (למשל &quot;ישיר&quot;).</li>
        <li>להזמנות מלפני 10.12.2026 אין באתר מקור, אבל מטא יכול לייחס גם אותן למודעות.</li>
      </ul>
      <p className="mt-2">ההשפעה האמיתית של המודעות נמצאת בין שני המספרים. כדי לראות כמה מהרכישות במטא הגיעו מצפייה בלבד, בלי לחיצה: במנהל המודעות, עמודות ← השוואת הגדרות שיוך (<span dir="ltr">Compare attribution settings</span>).</p>
    </aside>
  );
}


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

function Kpi({ label, value, sub, compare }: { label: string; value: string; sub?: string; compare?: Compare }) {
  return (
    <div className="rounded-xl border px-4 py-3" style={{ borderColor: "var(--border)", background: "var(--cream)" }}>
      <p className="text-xs font-medium" style={{ color: MUTED }}>{label}</p>
      <p className="text-2xl font-extrabold mt-1 tabular-nums" style={{ color: "var(--text)" }}>{value}</p>
      {sub && <p className="text-xs mt-0.5" style={{ color: MUTED }}>{sub}</p>}
      {typeof compare === "string" ? (
        <p className="text-xs mt-1" style={{ color: MUTED }}>{compare}</p>
      ) : compare && (
        <p className="text-xs mt-1" style={{ color: MUTED }}>
          {compare.change && (
            <span className="font-bold" style={{ color: compare.up == null ? "var(--text)" : compare.up ? "var(--green)" : "var(--maroon)" }}>
              {compare.up != null && <span aria-hidden>{compare.up ? "▲" : "▼"} </span>}{compare.change}
            </span>
          )}
          {compare.change && " · "}{compare.against}
        </p>
      )}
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
          <div className="flex flex-wrap justify-between gap-x-3 text-sm mb-1">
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
          <li key={s.label} className="grid grid-cols-[5.5rem_1fr_auto] sm:grid-cols-[7rem_1fr_8rem] items-center gap-2 sm:gap-3">
            <span className="text-sm" style={{ color: "var(--text)" }}>{s.label}</span>
            <div className="h-6 rounded-md" style={{ background: "var(--cream)" }}>
              <div className="h-6 rounded-md" style={{ width: `${(s.value / top) * 100}%`, background: BAR, minWidth: s.value > 0 ? 4 : 0 }} />
            </div>
            <span className="text-left whitespace-nowrap leading-tight tabular-nums">
              <span className="block text-sm font-bold" style={{ color: "var(--text)" }}>{num(s.value)}</span>
              {fromPrev != null && <span className="block text-[11px]" style={{ color: MUTED }}>{pct(fromPrev, 0)} מהשלב הקודם</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Visits over time as labelled rows, newest first: one row a day for a week,
 * one a week for longer ranges. Every row has its exact count, and a day before
 * tracking began says so rather than showing an empty bar.
 */
function DailyChart({ daily, trackingSince }: { daily: { day: string; visits: number; measured: boolean }[]; trackingSince: Date | null }) {
  const weekly = daily.length > 7;
  // Newest first; weeks are counted back from today, so the oldest may be shorter
  const size = weekly ? 7 : 1;
  const buckets: { days: typeof daily }[] = [];
  for (let end = daily.length; end > 0; end -= size) buckets.push({ days: daily.slice(Math.max(0, end - size), end) });
  const firstDay = trackingSince ? trackingSince.toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" }) : null;

  const rows = buckets.map(({ days }) => {
    const first = days[0].day, last = days[days.length - 1].day;
    const measured = days.filter((d) => d.measured);
    const startsHere = firstDay != null && days.some((d) => d.day === firstDay);
    return {
      key: first,
      label: weekly ? `${shortDay(first)}–${shortDay(last)}` : `${weekday(first)} ${shortDay(first)}`,
      visits: measured.reduce((s, d) => s + d.visits, 0),
      measured: measured.length > 0,
      note: startsHere && trackingSince ? `נמדד מ-${weekly ? `${shortDay(firstDay!)} ` : ""}${time(trackingSince)}` : null,
    };
  });
  const max = Math.max(1, ...rows.map((r) => r.visits));

  return (
    <figure>
      <figcaption className="text-sm mb-3" style={{ color: MUTED }}>{weekly ? "כניסות בכל שבוע" : "כניסות בכל יום"}</figcaption>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm">
            <span className="tabular-nums whitespace-nowrap" style={{ color: "var(--text)" }}>{r.label}</span>
            <div className="h-4 rounded" style={{ background: r.measured ? "var(--cream)" : "transparent" }}>
              {r.measured && <div className="h-4 rounded" style={{ width: `${(r.visits / max) * 100}%`, background: BAR, minWidth: r.visits > 0 ? 3 : 0 }} />}
            </div>
            <span className="text-left whitespace-nowrap tabular-nums leading-tight">
              {r.measured ? (
                <>
                  <span className="font-bold" style={{ color: "var(--text)" }}>{num(r.visits)}</span>
                  {r.note && <span className="block text-[11px]" style={{ color: MUTED }}>{r.note}</span>}
                </>
              ) : (
                <span className="text-xs" style={{ color: MUTED }}>לא נמדד</span>
              )}
            </span>
          </li>
        ))}
      </ul>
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
