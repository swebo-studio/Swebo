/**
 * SMS template definitions for messages sent via ActiveTrail.
 * Pure metadata + helper — safe to import from client components.
 * Actual values are stored in SiteConfig (key/value), edited at /admin/sms.
 */

export interface SmsTemplateDef {
  label: string;
  description: string;
  default: string;
  placeholders: { tag: string; desc: string }[];
  /** Heading the template is filed under at /admin/sms. */
  group?: string;
}

export const SMS_GROUP_GENERAL = "הודעות כלליות";
export const SMS_GROUP_STAGE_DELIVERY = "עדכוני סטטוס — משלוח עד הבית";
export const SMS_GROUP_STAGE_EPOST = "עדכוני סטטוס — משלוח לנקודת איסוף";
export const SMS_GROUP_STAGE_PICKUP = "עדכוני סטטוס — איסוף עצמי";
export const SMS_GROUP_PREORDER = "הזמנות מוקדמות";
export const SMS_GROUP_EXCHANGE = "קריאות החלפה";

const EXCHANGE_PLACEHOLDERS = [
  { tag: "{name}", desc: "שם הלקוח" },
  { tag: "{exchangeId}", desc: "מספר קריאת ההחלפה (6 ספרות אחרונות)" },
  { tag: "{orderId}", desc: "מספר ההזמנה המקורית (6 ספרות אחרונות)" },
  { tag: "{returnItems}", desc: "הפריטים שהלקוח מחזיר" },
  { tag: "{newItems}", desc: "הפריטים החדשים שנשלחים ללקוח" },
  { tag: "{shipment}", desc: "מספר המשלוח (ריק אם לא הוזן)" },
];

export const SMS_TEMPLATES: Record<string, SmsTemplateDef> = {
  "sms.couponSignup": {
    label: "קופון הרשמה לניוזלטר",
    description: "נשלח מיד לאחר הרשמה לדיוור (פופאפ / טופס בתחתית האתר)",
    default: "ברוך הבא למשפחת SWEBO! קוד הקופון שלך ל-5% הנחה על ההזמנה הראשונה: {code}. בתוקף ל-60 שעות.",
    placeholders: [
      { tag: "{code}", desc: "קוד הקופון" },
    ],
    group: SMS_GROUP_GENERAL,
  },
  "sms.couponReminder": {
    label: "תזכורת קופון לא נוצל",
    description: "נשלח אוטומטית 24 שעות לאחר ההרשמה אם הקופון עדיין לא נוצל",
    default: "תזכורת מ-SWEBO: עדיין לא ניצלת את קופון ה-5% שלך ({code})! הקופון בתוקף ל-36 שעות נוספות בלבד.",
    placeholders: [
      { tag: "{code}", desc: "קוד הקופון" },
    ],
    group: SMS_GROUP_GENERAL,
  },
  "sms.orderConfirmation": {
    label: "אישור הזמנה / תודה על הרכישה",
    description: "נשלח ללקוח מיד לאחר תשלום מוצלח",
    default: 'תודה {name}! ההזמנה שלך ב-SWEBO התקבלה (#{orderId}): {items}. סה"כ: ₪{total}. נעדכן כשתצא למשלוח.',
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{items}", desc: "רשימת פריטים בהזמנה" },
      { tag: "{total}", desc: "סכום לתשלום" },
    ],
    group: SMS_GROUP_GENERAL,
  },
  "sms.codConfirmation": {
    label: "אישור הזמנה — מזומן לשליח",
    description: "נשלח במקום אישור ההזמנה הרגיל, כשמאשרים בניהול הזמנה שהוגדרה בעריכה כמשלוח בתשלום מזומן לשליח",
    default: "היי {name}! ❤️ ההזמנה שלך ב-SWEBO אושרה (#{orderId}): {items}.\n\nהתשלום במזומן לשליח בעת קבלת החבילה: ₪{cod}.\nנא להכין את הסכום. נעדכן כשההזמנה תצא למשלוח.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{items}", desc: "רשימת פריטים בהזמנה" },
      { tag: "{address}", desc: "כתובת המשלוח" },
      { tag: "{cod}", desc: "הסכום לתשלום לשליח במזומן" },
    ],
    group: SMS_GROUP_GENERAL,
  },
  "sms.storePurchase": {
    label: "קנייה בחנות — תודה על הרכישה",
    description: "נשלח במקום אישור ההזמנה הרגיל, כשמאשרים בניהול הזמנה שהוגדרה בעריכה כקנייה בחנות. ההזמנה עוברת ישירות להזמנות שבוצעו",
    default: "היי {name}, תודה שביקרת ורכשת אצלנו בסטודיו של SWEBO! 🖤\nמספר הזמנה: {orderId}\nפירוט הרכישה שלך:\n{items}\nסה״כ לתשלום: {total} ₪\nשמחנו לארח אותך ומקווים שנהנית מחוויית הקנייה אצלנו. תתחדש ומחכים לראות אותך שוב!\nSWEBO | BUILD ON UNIQUENESS.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{items}", desc: "פירוט הפריטים — שורה לכל פריט עם מידה, כמות ומחיר" },
      { tag: "{total}", desc: "סכום הרכישה הכולל" },
    ],
    group: SMS_GROUP_GENERAL,
  },
  "sms.collabOrder": {
    label: "הזמנה חדשה ליוצר תוכן",
    description: "נשלח ליוצר התוכן אחרי כל הזמנה ששולמה עם קוד שיתוף הפעולה שלו (רק שם הלקוח, הסכום והעמלה — בלי טלפון או כתובת)",
    default: "הזמנה חדשה דרך הקוד {code}\nשם הלקוח: {name}\nסכום מוצרים: {amount} ₪\nהעמלה שלך: {commission} ₪",
    placeholders: [
      { tag: "{code}", desc: "קוד שיתוף הפעולה" },
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{amount}", desc: "סכום המוצרים אחרי הנחות, ללא משלוח" },
      { tag: "{commission}", desc: "העמלה של יוצר התוכן מההזמנה" },
    ],
    group: SMS_GROUP_GENERAL,
  },

  // ── Exchanges ─────────────────────────────────────────────────────────
  "sms.exchangeOpened": {
    label: "קריאת החלפה נפתחה",
    description: "נשלח ללקוח ברגע שפותחים בניהול קריאת החלפה להזמנה שלו",
    default: "היי {name}! פתחנו עבורך קריאת החלפה #{exchangeId} להזמנה #{orderId} 🔄\nמוחזר אלינו: {returnItems}\nנשלח אליך: {newItems}\nנעדכן אותך בכל שלב. SWEBO",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },
  "sms.exchangePacked": {
    label: "החלפה — המוצר החדש נארז",
    description: "נשלח כשמסמנים בניהול שהמוצר החדש של קריאת ההחלפה נארז",
    default: "היי {name}, המוצר החדש בקריאת ההחלפה #{exchangeId} נארז ויוצא אליך בקרוב 📦",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },
  "sms.exchangeShipped": {
    label: "החלפה — המוצר החדש יצא למשלוח",
    description: "נשלח כשמסמנים בניהול שהמוצר החדש של קריאת ההחלפה יצא למשלוח",
    default: "היי {name}, המוצר החדש בקריאת ההחלפה #{exchangeId} יצא אליך למשלוח 🚚\n{newItems}",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },
  "sms.exchangeDelivered": {
    label: "החלפה — המוצר החדש נמסר",
    description: "נשלח כשמסמנים בניהול שהמוצר החדש של קריאת ההחלפה נמסר ללקוח",
    default: "היי {name}, המוצר החדש בקריאת ההחלפה #{exchangeId} נמסר לך. תתחדש! 🖤 SWEBO",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },
  "sms.exchangeReturnReceived": {
    label: "החלפה — המוצר המוחזר התקבל",
    description: "נשלח כשמסמנים בניהול שהמוצר שהלקוח החזיר הגיע לסטודיו ונמצא תקין (מוצר שסומן כלא תקין לא שולח הודעה)",
    default: "היי {name}, המוצר שהחזרת ({returnItems}) הגיע אלינו לסטודיו ונמצא תקין. תודה! SWEBO",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },
  "sms.exchangeCancelled": {
    label: "קריאת החלפה בוטלה",
    description: "נשלח כשמבטלים בניהול קריאת החלפה",
    default: "היי {name}, קריאת ההחלפה #{exchangeId} להזמנה #{orderId} בוטלה. לכל שאלה אנחנו כאן. SWEBO",
    placeholders: EXCHANGE_PLACEHOLDERS,
    group: SMS_GROUP_EXCHANGE,
  },

  // ── Preorders ─────────────────────────────────────────────────────────
  "sms.preorderConfirmation": {
    label: "אישור הזמנה מוקדמת",
    description: "נשלח במקום אישור ההזמנה הרגיל, מיד לאחר תשלום על הזמנה שיש בה מוצר במכירה מוקדמת",
    default: "היי! ❤️ תודה שהזמנת מ-SWEBO!\n\nהזמנה מספר {orderId} התקבלה בהצלחה ✅\n\n🚨❗️ שימו לב – זוהי הזמנה מוקדמת!\n\nנא לשים לב לפרטי המכירה המוקדמת ולמועדי האספקה המשוערים המצוינים בעמוד המוצר באתר.\n\nברגע שההזמנה תהיה מוכנה ותועבר לחברת המשלוחים, תקבלו עדכון נוסף 📦\n\nתודה שבחרתם ב-SWEBO ❤️",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{items}", desc: "רשימת פריטים בהזמנה" },
      { tag: "{total}", desc: "סכום לתשלום" },
    ],
    group: SMS_GROUP_PREORDER,
  },
  "sms.preorderReleased": {
    label: "הזמנה מוקדמת שוחררה — משלוח עד הבית",
    description: "נשלח כשמשחררים הזמנה מוקדמת של משלוח עד הבית (אחרי שנפתח לה משלוח ב-HFD)",
    default: "היי! ❤️\n\nההזמנה המוקדמת שלך מ-SWEBO נארזה והועברה לחברת המשלוחים! 📦\n\nבקרוב תקבל עדכון בנוגע למסירת המשלוח.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{shipment}", desc: "מספר משלוח HFD" },
    ],
    group: SMS_GROUP_PREORDER,
  },
  "sms.preorderReleasedEpost": {
    label: "הזמנה מוקדמת שוחררה — נקודת איסוף",
    description: "נשלח כשמשחררים הזמנה מוקדמת למשלוח לנקודת איסוף (אחרי שנפתח לה משלוח ב-HFD)",
    default: "היי! ❤️\n\nההזמנה המוקדמת שלך מ-SWEBO נארזה והועברה למשלוח לנקודת האיסוף שבחרת! 📦\n\nתקבל הודעה ברגע שהחבילה תהיה מוכנה לאיסוף.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{pudo}", desc: "שם נקודת האיסוף" },
      { tag: "{shipment}", desc: "מספר משלוח HFD" },
    ],
    group: SMS_GROUP_PREORDER,
  },
  "sms.preorderReleasedPickup": {
    label: "הזמנה מוקדמת שוחררה — איסוף עצמי",
    description: "נשלח כשמשחררים הזמנה מוקדמת באיסוף עצמי (אין משלוח ב-HFD). השאירו ריק כדי לא לשלוח",
    default: "היי! ❤️\n\nההזמנה המוקדמת שלך מ-SWEBO נארזה! 📦\n\nנעדכן ברגע שתהיה מוכנה לאיסוף.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_PREORDER,
  },

  // ── Stage updates: home delivery (also the fallback for legacy orders
  //    saved before deliveryMode existed) ──────────────────────────────────
  "sms.stagePacked": {
    label: "ההזמנה ארוזה",
    description: 'נשלח כשמעבירים הזמנת משלוח עד הבית לשלב "ארוז"',
    default: "היי {name}, ההזמנה שלך ב-SWEBO (#{orderId}) ארוזה ומוכנה לצאת לדרך. נעדכן ברגע שתישלח.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_STAGE_DELIVERY,
  },
  "sms.stageShipped": {
    label: "ההזמנה נשלחה",
    description: 'נשלח כשמעבירים הזמנת משלוח עד הבית לשלב "במשלוח"',
    default: "{name}, ההזמנה שלך ב-SWEBO (#{orderId}) יצאה למשלוח! היא תגיע אליך בימים הקרובים.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{shipment}", desc: "מספר משלוח HFD (ריק אם אין)" },
    ],
    group: SMS_GROUP_STAGE_DELIVERY,
  },
  "sms.stageDone": {
    label: "ההזמנה הושלמה",
    description: 'נשלח כשמעבירים הזמנת משלוח עד הבית לשלב "בוצע"',
    default: "ההזמנה שלך ב-SWEBO (#{orderId}) הושלמה. תודה שקנית אצלנו, {name}!",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_STAGE_DELIVERY,
  },

  // ── Stage updates: epost — ships via HFD, collected at a pickup point ───
  "sms.stagePackedEpost": {
    label: "ההזמנה ארוזה (נקודת איסוף)",
    description: 'נשלח כשמעבירים הזמנה לנקודת איסוף לשלב "ארוז"',
    default: "היי {name}, ההזמנה שלך ב-SWEBO (#{orderId}) ארוזה ומוכנה לצאת לדרך. נעדכן ברגע שתישלח לנקודת האיסוף.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{pudo}", desc: "שם נקודת האיסוף (ריק אם אין)" },
    ],
    group: SMS_GROUP_STAGE_EPOST,
  },
  "sms.stageShippedEpost": {
    label: "ההזמנה בדרך לנקודת האיסוף",
    description: 'נשלח כשמעבירים הזמנה לנקודת איסוף לשלב "במשלוח"',
    default: "{name}, ההזמנה שלך ב-SWEBO (#{orderId}) בדרך לנקודת האיסוף {pudo}. נעדכן ברגע שתהיה מוכנה לאיסוף.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{pudo}", desc: "שם נקודת האיסוף (ריק אם אין)" },
      { tag: "{shipment}", desc: "מספר משלוח HFD (ריק אם אין)" },
    ],
    group: SMS_GROUP_STAGE_EPOST,
  },
  "sms.stageDoneEpost": {
    label: "ההזמנה נאספה (נקודת איסוף)",
    description: 'נשלח כשמעבירים הזמנה לנקודת איסוף לשלב "בוצע"',
    default: "ההזמנה שלך ב-SWEBO (#{orderId}) נאספה. תודה שקנית אצלנו, {name}!",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
      { tag: "{pudo}", desc: "שם נקודת האיסוף (ריק אם אין)" },
    ],
    group: SMS_GROUP_STAGE_EPOST,
  },

  // ── Stage updates: self-pickup orders (nothing is ever shipped) ─────────
  "sms.stagePackedPickup": {
    label: "ההזמנה ארוזה (איסוף עצמי)",
    description: 'נשלח כשמעבירים הזמנת איסוף עצמי לשלב "ארוז"',
    default: "היי {name}, ההזמנה שלך ב-SWEBO (#{orderId}) ארוזה. נעדכן ברגע שתהיה מוכנה לאיסוף.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_STAGE_PICKUP,
  },
  "sms.stageShippedPickup": {
    label: "ההזמנה מוכנה לאיסוף",
    description: 'נשלח כשמעבירים הזמנת איסוף עצמי לשלב "במשלוח"',
    default: "{name}, ההזמנה שלך ב-SWEBO (#{orderId}) מוכנה לאיסוף! נשמח לראות אותך.",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_STAGE_PICKUP,
  },
  "sms.stageDonePickup": {
    label: "ההזמנה נאספה",
    description: 'נשלח כשמעבירים הזמנת איסוף עצמי לשלב "בוצע"',
    default: "ההזמנה שלך ב-SWEBO (#{orderId}) נאספה. תודה שקנית אצלנו, {name}!",
    placeholders: [
      { tag: "{name}", desc: "שם הלקוח" },
      { tag: "{orderId}", desc: "מספר הזמנה (6 ספרות אחרונות)" },
    ],
    group: SMS_GROUP_STAGE_PICKUP,
  },
};

/**
 * Stage key (Order.orderStage) → SMS template key, one per delivery flavour.
 * Stages absent here send nothing (e.g. "received" — already covered by the
 * order-confirmation SMS).
 */
export const STAGE_SMS_TEMPLATE: Record<
  string,
  { home: string; epost: string; pickup: string }
> = {
  packed:  { home: "sms.stagePacked",  epost: "sms.stagePackedEpost",  pickup: "sms.stagePackedPickup" },
  shipped: { home: "sms.stageShipped", epost: "sms.stageShippedEpost", pickup: "sms.stageShippedPickup" },
  done:    { home: "sms.stageDone",    epost: "sms.stageDoneEpost",    pickup: "sms.stageDonePickup" },
};

/**
 * Which template a stage change should use. Legacy orders saved before
 * deliveryMode existed have it null and fall back to the home-delivery track,
 * matching how the admin orders page labels them.
 */
export function stageSmsTemplateKey(
  stage: string,
  deliveryMode: string | null | undefined
): string | null {
  const entry = STAGE_SMS_TEMPLATE[stage];
  if (!entry) return null;
  if (deliveryMode === "self") return entry.pickup;
  if (deliveryMode === "epost") return entry.epost;
  return entry.home;
}

/** The text a released preorder's buyer gets, by how it is delivered. */
export function preorderReleasedTemplateKey(deliveryMode: string | null | undefined): string {
  if (deliveryMode === "self") return "sms.preorderReleasedPickup";
  if (deliveryMode === "epost") return "sms.preorderReleasedEpost";
  return "sms.preorderReleased";
}

/** At or below this many credits every admin gets one "time to refill" SMS. */
export const SMS_LOW_BALANCE_THRESHOLD = 300;

const GSM7_BASIC ="@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€\f"; // cost two characters each

export interface SmsCost {
  chars: number;
  credits: number;
  /** Characters that must go for the message to cost one credit less (0 at one credit). */
  charsToSave: number;
}

/**
 * What a message costs in ActiveTrail credits — every segment is billed as a
 * separate SMS. Plain Latin text fits 160 characters (153 per part once
 * split), but a single Hebrew letter, ₪ or emoji switches the whole message
 * to Unicode: 70 characters, 67 per part. Every SWEBO message is Hebrew.
 */
export function smsCost(text: string): SmsCost {
  if (!text) return { chars: 0, credits: 0, charsToSave: 0 };
  const gsm = [...text].every((c) => GSM7_BASIC.includes(c) || GSM7_EXTENDED.includes(c));
  const chars = gsm
    ? [...text].reduce((n, c) => n + (GSM7_EXTENDED.includes(c) ? 2 : 1), 0)
    : text.length; // UTF-16 units — an emoji takes two, as it does on the wire
  const [single, part] = gsm ? [160, 153] : [70, 67];
  const capacity = (credits: number) => (credits <= 1 ? single : credits * part);
  const credits = chars <= single ? 1 : Math.ceil(chars / part);
  return { chars, credits, charsToSave: credits > 1 ? chars - capacity(credits - 1) : 0 };
}

export function renderSmsTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}
