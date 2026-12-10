import { prisma } from "@/lib/db";

/**
 * The store's change log for the analytics page: what admins changed that can
 * move the numbers. Recorded by the admin routes that make the change. Never
 * throws — the change itself has already been saved.
 */
export type ChangeKind = "price" | "product" | "collection" | "promotion" | "shipping" | "design" | "store";

export async function logChange(kind: ChangeKind, summary: string) {
  try {
    await prisma.changeLog.create({ data: { kind, summary: summary.slice(0, 300) } });
  } catch (e) {
    console.error("[ChangeLog] not saved:", kind, summary, e);
  }
}

export const ils = (n: number | null | undefined) => (n == null ? "—" : `₪${Math.round(n * 100) / 100}`);

/** Price, sale-price and visibility changes between a product's two versions. */
export async function logProductChanges(
  before: { nameHe: string; price: number; comparePrice: number | null; active: boolean },
  after: { nameHe: string; price: number; comparePrice: number | null; active: boolean },
) {
  const name = after.nameHe || before.nameHe;
  if (before.price !== after.price) {
    await logChange("price", `מחיר ${name}: מ-${ils(before.price)} ל-${ils(after.price)}`);
  }
  if ((before.comparePrice ?? null) !== (after.comparePrice ?? null)) {
    await logChange("price", after.comparePrice
      ? `${name}: מחיר לפני הנחה ${ils(after.comparePrice)} (מוצג כמבצע)`
      : `${name}: הוסר המחיר לפני הנחה`);
  }
  if (before.active !== after.active) {
    await logChange("product", after.active ? `${name} חזר להיות מוצג באתר` : `${name} הוסתר מהאתר`);
  }
}

/**
 * Settings (SiteConfig keys) that matter to the analytics page, with how a
 * change to each reads. Contact details, legal texts, SMS wording and the
 * like are left out.
 */
const SETTING_CHANGES: { prefix: string; kind: ChangeKind; label: string }[] = [
  { prefix: "siteLock.enabled", kind: "store", label: "נעילת האתר" },
  { prefix: "siteLock.", kind: "store", label: "עמוד האתר הסגור" },
  { prefix: "shippingInfo.", kind: "shipping", label: "מידע על משלוחים בעמוד המוצר" },
  { prefix: "selfPickup.", kind: "shipping", label: "פרטי איסוף עצמי" },
  { prefix: "hero.", kind: "design", label: "באנר הפתיחה בעמוד הבית" },
  { prefix: "announcement.", kind: "design", label: "פס ההודעות בראש האתר" },
  { prefix: "sizeGuide.", kind: "design", label: "מדריך המידות" },
  { prefix: "sizeChart.", kind: "design", label: "טבלת המידות" },
  { prefix: "careGuide.", kind: "design", label: "הוראות הכביסה" },
  { prefix: "seo.", kind: "design", label: "כותרת האתר בגוגל ובשיתופים" },
];

/** Logs the settings a save actually changed, one line per area. */
export async function logSettingChanges(before: Record<string, string>, after: Record<string, string>) {
  const logged = new Set<string>();
  for (const [key, value] of Object.entries(after)) {
    if ((before[key] ?? "") === (value ?? "")) continue;
    const rule = SETTING_CHANGES.find((r) => key.startsWith(r.prefix));
    if (!rule || logged.has(rule.label)) continue;
    logged.add(rule.label);
    if (key === "siteLock.enabled") {
      await logChange("store", value === "true" ? "האתר ננעל ללקוחות" : "האתר נפתח מחדש ללקוחות");
    } else {
      await logChange(rule.kind, `עודכן: ${rule.label}`);
    }
  }
}
