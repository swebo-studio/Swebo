/**
 * Where a visit or an order came from, with Meta split into its ads and its
 * unpaid links. Shared by the admin orders list and the analytics page.
 *
 * A Meta link counts as an ad when its utm_medium says so — Meta's ads are
 * tagged "ig / paid" and "fb / paid", unpaid Instagram links "ig / social".
 * A link with only an fbclid can't be told apart (Meta adds it to unpaid
 * links too), so it counts as unpaid.
 */
export type Channel = "meta_paid" | "meta_organic" | "google" | "organic" | "direct";
export const CHANNELS: Channel[] = ["meta_paid", "meta_organic", "google", "organic", "direct"];

export const CHANNEL_LABEL: Record<Channel, string> = {
  meta_paid: "מטא · ממומן",
  meta_organic: "מטא · לא ממומן",
  google: "גוגל",
  organic: "אתרים ואפליקציות אחרים",
  direct: "ישיר",
};

/** Longer names, for the analytics page where there is room to explain. */
export const CHANNEL_LABEL_LONG: Record<Channel, string> = {
  meta_paid: "מטא · מודעות ממומנות",
  meta_organic: "מטא · לא ממומן (פוסטים, ביו, שיתופים)",
  google: "גוגל",
  organic: "אתרים ואפליקציות אחרים",
  direct: "ישיר (הקלדת כתובת, סימנייה)",
};

const PAID_MEDIUM = /^(paid|paid[_ -]?social|cpc|ppc|cpm|ads?|sponsored)$/;

/** "ig / paid" → true; the medium is what follows " / " in a visit's detail. */
export function isPaidDetail(detail: string | null | undefined): boolean {
  const medium = (detail ?? "").split(" / ")[1]?.trim().toLowerCase() ?? "";
  return PAID_MEDIUM.test(medium);
}

/** null when the order or visit has no recorded source (placed before tracking began). */
export function channelOf(source: string | null | undefined, detail: string | null | undefined): Channel | null {
  if (source === "meta") return isPaidDetail(detail) ? "meta_paid" : "meta_organic";
  if (source === "google" || source === "organic" || source === "direct") return source;
  return null;
}
