"use client";
import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import ConfirmModal from "@/components/ConfirmModal";
import { parseSizePresets, parseSizeLabels, MAX_SIZE_LABEL, type SizePreset } from "@/lib/sizes";
import { SELF_PICKUP_DEFAULT_TEXT, SELF_PICKUP_LOCATION } from "@/lib/selfPickup";
import { SEO_KEYS, SEO_DEFAULTS, SEO_TITLE_LIMIT, SEO_DESCRIPTION_LIMIT } from "@/lib/seo";

interface SizeRow { size: string; chest: number; waist: number; length: number }
interface AdminPhone { id: string; phone: string; label: string | null; orderSms: boolean; role: "admin" | "analytics" }

const DEFAULT_SIZES: SizeRow[] = [
  { size: "S",  chest: 96,  waist: 80,  length: 68 },
  { size: "M",  chest: 100, waist: 84,  length: 70 },
  { size: "L",  chest: 108, waist: 92,  length: 72 },
  { size: "XL", chest: 116, waist: 100, length: 74 },
];

export default function AdminConfigPage() {
  const [hero, setHero] = useState({ slogan: "", catalogName: "", imagePath: "", videoPath: "", imagePathMobile: "", videoPathMobile: "" });
  const [contact, setContact] = useState({ whatsapp: "", instagram: "", tiktok: "", email: "" });
  const [sizes, setSizes] = useState<SizeRow[]>(DEFAULT_SIZES);
  const [sizePresets, setSizePresets] = useState<SizePreset[]>(() => parseSizePresets(null));
  const [announcementItems, setAnnouncementItems] = useState<{ text: string; url: string }[]>([]);
  const [sizeGuideImages, setSizeGuideImages] = useState<string[]>([]);
  const [showSizeChart, setShowSizeChart] = useState(true);
  const [careImage, setCareImage] = useState("");
  const [phones, setPhones] = useState<AdminPhone[]>([]);
  const [newPhone, setNewPhone] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "analytics">("admin");
  const [phoneError, setPhoneError] = useState("");
  const [legal, setLegal] = useState({ privacy: "", terms: "" });
  const [seo, setSeo] = useState({ title: "", description: "" });
  const [shippingInfoText, setShippingInfoText] = useState("משלוח עד הבית - ₪40\nמשלוח לנקודת איסוף - ₪25\n\nתשלום מאובטח דרך HYP");
  const [selfPickupText, setSelfPickupText] = useState(SELF_PICKUP_DEFAULT_TEXT);
  const [orderSteps, setOrderSteps] = useState({
    step1: "ההזמנה התקבלה",
    step2: "ארוז ונשלח תוך 1-2 ימי עסקים",
    step3Home: "משלוח עד הבית",
    step3Epost: "זמין לאיסוף בנקודת EPOST",
    step3Self: "מוכן לאיסוף",
  });
  const [saving, setSaving] = useState(false);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void } | null>(null);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState<"image" | "video" | "imageMobile" | "videoMobile" | "sizeGuide" | "careGuide" | null>(null);
  const heroImageRef = useRef<HTMLInputElement>(null);
  const heroVideoRef = useRef<HTMLInputElement>(null);
  const heroImageMobileRef = useRef<HTMLInputElement>(null);
  const heroVideoMobileRef = useRef<HTMLInputElement>(null);
  const sizeGuideRef = useRef<HTMLInputElement>(null);
  const careGuideRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/admin/config").then((r) => r.json()).then((cfg) => {
      setHero({
        slogan: cfg["hero.slogan"] || "",
        catalogName: cfg["hero.catalogName"] || "",
        imagePath: cfg["hero.imagePath"] || "",
        videoPath: cfg["hero.videoPath"] || "",
        imagePathMobile: cfg["hero.imagePathMobile"] || "",
        videoPathMobile: cfg["hero.videoPathMobile"] || "",
      });
      setContact({
        whatsapp: cfg["contact.whatsapp"] || "",
        instagram: cfg["contact.instagram"] || "",
        tiktok: cfg["contact.tiktok"] || "",
        email: cfg["contact.email"] || "",
      });
      if (cfg["sizeChart"]) {
        try { setSizes(JSON.parse(cfg["sizeChart"])); } catch {}
      }
      setSizePresets(parseSizePresets(cfg["sizes.presets"]));
      const raw: string = cfg["announcement.items"] || "";
      setAnnouncementItems(
        raw.split("\n").map(s => s.trim()).filter(Boolean).map(s => {
          const pipe = s.indexOf("|");
          return pipe === -1 ? { text: s, url: "" } : { text: s.slice(0, pipe).trim(), url: s.slice(pipe + 1).trim() };
        })
      );
      try {
        const paths = cfg["sizeGuide.imagePaths"] ? JSON.parse(cfg["sizeGuide.imagePaths"]) : null;
        if (Array.isArray(paths) && paths.length > 0) {
          setSizeGuideImages(paths);
        } else if (cfg["sizeGuide.imagePath"]) {
          setSizeGuideImages([cfg["sizeGuide.imagePath"]]);
        }
      } catch { if (cfg["sizeGuide.imagePath"]) setSizeGuideImages([cfg["sizeGuide.imagePath"]]); }
      setShowSizeChart(cfg["sizeChart.showTable"] !== "false");
      setCareImage(cfg["careGuide.imagePath"] || "");
      setLegal({ privacy: cfg["legal.privacy"] || "", terms: cfg["legal.terms"] || "" });
      setSeo({ title: cfg[SEO_KEYS.title] || "", description: cfg[SEO_KEYS.description] || "" });
      if (cfg["shippingInfo.text"]) setShippingInfoText(cfg["shippingInfo.text"]);
      if (cfg["selfPickup.text"]) setSelfPickupText(cfg["selfPickup.text"]);
      setOrderSteps((prev) => ({
        step1: cfg["orderSteps.step1"] || prev.step1,
        step2: cfg["orderSteps.step2"] || prev.step2,
        step3Home: cfg["orderSteps.step3Home"] || prev.step3Home,
        step3Epost: cfg["orderSteps.step3Epost"] || prev.step3Epost,
        step3Self: cfg["orderSteps.step3Self"] || prev.step3Self,
      }));
    });
    fetchPhones();
  }, []);

  function fetchPhones() {
    fetch("/api/admin/phones").then((r) => r.json()).then(setPhones).catch(() => {});
  }

  async function addPhone() {
    setPhoneError("");
    if (!newPhone.trim()) return;
    const res = await fetch("/api/admin/phones", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: newPhone.trim(), label: newLabel.trim() || undefined, role: newRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPhoneError(data.error || "שגיאה בהוספת מספר");
      return;
    }
    setNewPhone("");
    setNewLabel("");
    setNewRole("admin");
    fetchPhones();
  }

  async function toggleOrderSms(id: string, orderSms: boolean) {
    setPhones((prev) => prev.map((p) => (p.id === id ? { ...p, orderSms } : p)));
    const res = await fetch("/api/admin/phones", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, orderSms }),
    });
    if (!res.ok) fetchPhones();
  }

  async function changeRole(id: string, role: AdminPhone["role"]) {
    setPhones((prev) => prev.map((p) => (p.id === id ? { ...p, role, orderSms: role === "analytics" ? false : p.orderSms } : p)));
    const res = await fetch("/api/admin/phones", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, role }),
    });
    if (!res.ok) fetchPhones();
  }

  async function deletePhone(id: string) {
    setConfirmState({ message: "להסיר את המספר הזה מרשימת המנהלים?", onConfirm: async () => {
      setConfirmState(null);
      await fetch("/api/admin/phones", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      fetchPhones();
    }});
  }

  async function uploadFile(file: File, type: "image" | "video" | "imageMobile" | "videoMobile" | "sizeGuide" | "careGuide") {
    setUploading(type);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (type === "image") setHero((h) => ({ ...h, imagePath: data.url, videoPath: "" }));
    else if (type === "video") setHero((h) => ({ ...h, videoPath: data.url, imagePath: "" }));
    else if (type === "imageMobile") setHero((h) => ({ ...h, imagePathMobile: data.url, videoPathMobile: "" }));
    else if (type === "videoMobile") setHero((h) => ({ ...h, videoPathMobile: data.url, imagePathMobile: "" }));
    else if (type === "careGuide") setCareImage(data.url);
    else setSizeGuideImages((prev) => [...prev, data.url]);
    setUploading(null);
  }

  async function handleSave() {
    setSaving(true);
    await fetch("/api/admin/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        "hero.slogan": hero.slogan,
        "hero.catalogName": hero.catalogName,
        "hero.imagePath": hero.imagePath,
        "hero.videoPath": hero.videoPath,
        "hero.imagePathMobile": hero.imagePathMobile,
        "hero.videoPathMobile": hero.videoPathMobile,
        "sizeChart": JSON.stringify(sizes.filter((r) => r.size.trim())),
        "sizes.presets": JSON.stringify(
          sizePresets
            .map((p) => ({ name: p.name.trim(), sizes: parseSizeLabels(p.sizes.join(",")) }))
            .filter((p) => p.name && p.sizes.length > 0)
        ),
        "sizeChart.showTable": showSizeChart ? "true" : "false",
        "sizeGuide.imagePaths": JSON.stringify(sizeGuideImages),
        "sizeGuide.imagePath": sizeGuideImages[0] ?? "",
        "careGuide.imagePath": careImage,
        "contact.whatsapp": contact.whatsapp,
        "contact.instagram": contact.instagram,
        "contact.tiktok": contact.tiktok,
        "contact.email": contact.email,
        "announcement.items": announcementItems
          .filter(i => i.text.trim())
          .map(i => i.url.trim() ? `${i.text}|${i.url}` : i.text)
          .join("\n"),
        "legal.privacy": legal.privacy,
        "legal.terms": legal.terms,
        [SEO_KEYS.title]: seo.title.trim(),
        [SEO_KEYS.description]: seo.description.trim(),
        "shippingInfo.text": shippingInfoText,
        "selfPickup.text": selfPickupText,
        "orderSteps.step1": orderSteps.step1,
        "orderSteps.step2": orderSteps.step2,
        "orderSteps.step3Home": orderSteps.step3Home,
        "orderSteps.step3Epost": orderSteps.step3Epost,
        "orderSteps.step3Self": orderSteps.step3Self,
      }),
    });
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const inputStyle = { background: "var(--cream-dark)", borderColor: "var(--border)", color: "var(--text)" };

  return (
    <>
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-extrabold mb-8 text-right" style={{ color: "var(--text)" }}>הגדרות אתר</h1>

      {/* ── Announcement bar ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center justify-between mb-4">
          <button
            type="button"
            onClick={() => setAnnouncementItems(prev => [...prev, { text: "", url: "" }])}
            className="text-sm px-4 py-2 rounded-xl font-bold transition-opacity hover:opacity-80"
            style={{ background: "var(--text)", color: "var(--cream)" }}
          >
            + הוסף הודעה
          </button>
          <h2 className="font-bold text-lg text-right" style={{ color: "var(--text)" }}>פס הודעות עליון</h2>
        </div>
        {announcementItems.length === 0 && (
          <p className="text-sm text-center py-4" style={{ color: "var(--text-muted)" }}>אין הודעות — הפס יוסתר</p>
        )}
        <div className="flex flex-col gap-3">
          {announcementItems.map((item, i) => (
            <div key={i} className="flex flex-col gap-1.5 p-3 rounded-xl border" style={{ borderColor: "var(--border)", background: "var(--cream-dark)" }}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAnnouncementItems(prev => prev.filter((_, idx) => idx !== i))}
                  className="text-xs px-2 py-1 rounded-lg border flex-shrink-0 transition-opacity hover:opacity-70"
                  style={{ borderColor: "#f5e8e8", color: "var(--maroon)" }}
                >
                  הסר
                </button>
                <input
                  type="text"
                  value={item.text}
                  onChange={e => setAnnouncementItems(prev => prev.map((x, idx) => idx === i ? { ...x, text: e.target.value } : x))}
                  placeholder="טקסט ההודעה"
                  className="flex-1 px-3 py-2 rounded-lg border text-right outline-none text-sm"
                  style={{ background: "var(--cream)", borderColor: "var(--border)", color: "var(--text)" }}
                  dir="rtl"
                />
              </div>
              <input
                type="text"
                value={item.url}
                onChange={e => setAnnouncementItems(prev => prev.map((x, idx) => idx === i ? { ...x, url: e.target.value } : x))}
                placeholder="קישור (אופציונלי) — /catalog או https://..."
                className="w-full px-3 py-2 rounded-lg border text-right outline-none text-sm"
                style={{ background: "var(--cream)", borderColor: "var(--border)", color: "var(--text-muted)" }}
                dir="ltr"
              />
            </div>
          ))}
        </div>
      </section>

      {/* ── Hero section ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-4 text-right" style={{ color: "var(--text)" }}>Hero – מסך פתיחה</h2>
        <div className="flex flex-col gap-3">
          {[
            { key: "slogan",      label: "סלוגן (שורה גדולה)" },
            { key: "catalogName", label: "שם קטלוג (שורה קטנה מעל הסלוגן)" },
          ].map((f) => (
            <div key={f.key} className="flex flex-col gap-1">
              <label className="text-sm text-right" style={{ color: "var(--text-muted)" }}>{f.label}</label>
              <input
                type="text"
                value={hero[f.key as keyof typeof hero]}
                onChange={(e) => setHero((h) => ({ ...h, [f.key]: e.target.value }))}
                className="px-4 py-2.5 rounded-xl border text-right outline-none text-sm"
                style={inputStyle}
              />
            </div>
          ))}

          {/* Media: image or video — mutually exclusive — desktop */}
          <div className="mt-2 flex flex-col gap-3">
            <p className="text-sm text-right font-medium" style={{ color: "var(--text-muted)" }}>
              מדיה לרקע — מחשב (תמונה או וידאו — אחד בלבד)
            </p>

            {/* Preview */}
            {hero.videoPath && (
              <video src={hero.videoPath} muted loop autoPlay playsInline className="w-full h-40 object-cover rounded-xl border" style={{ borderColor: "var(--border)" }} />
            )}
            {hero.imagePath && !hero.videoPath && (
              <div className="relative w-full h-40 rounded-xl overflow-hidden border" style={{ borderColor: "var(--border)" }}>
                <Image src={hero.imagePath} alt="hero preview" fill className="object-cover" />
              </div>
            )}

            <div className="flex gap-2 flex-wrap justify-end">
              <input type="file" accept="image/*" ref={heroImageRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "image"); }} />
              <input type="file" accept="video/mp4,video/webm" ref={heroVideoRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "video"); }} />

              <button
                onClick={() => heroImageRef.current?.click()}
                disabled={uploading !== null}
                className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
                style={{ borderColor: "var(--border)", color: "var(--text)" }}
              >
                {uploading === "image" ? "מעלה..." : "העלה תמונה"}
              </button>
              <div className="flex flex-col items-end gap-1">
                <button
                  onClick={() => heroVideoRef.current?.click()}
                  disabled={uploading !== null}
                  className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
                  style={{ borderColor: "var(--border)", color: "var(--text)" }}
                >
                  {uploading === "video" ? "מעלה..." : "העלה וידאו"}
                </button>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>MP4 בלבד (לא MOV)</span>
              </div>
              {(hero.imagePath || hero.videoPath) && (
                <button
                  onClick={() => setHero((h) => ({ ...h, imagePath: "", videoPath: "" }))}
                  className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70"
                  style={{ borderColor: "var(--maroon)", color: "var(--maroon)" }}
                >
                  הסר
                </button>
              )}
            </div>
          </div>

          {/* Media: image or video — mutually exclusive — mobile */}
          <div className="mt-2 flex flex-col gap-3 pt-4 border-t" style={{ borderColor: "var(--border)" }}>
            <p className="text-sm text-right font-medium" style={{ color: "var(--text-muted)" }}>
              מדיה לרקע — נייד (אופציונלי, אחרת מוצגת מדיית המחשב)
            </p>

            {/* Preview */}
            {hero.videoPathMobile && (
              <video src={hero.videoPathMobile} muted loop autoPlay playsInline className="w-32 h-40 object-cover rounded-xl border mr-0 ml-auto" style={{ borderColor: "var(--border)" }} />
            )}
            {hero.imagePathMobile && !hero.videoPathMobile && (
              <div className="relative w-32 h-40 rounded-xl overflow-hidden border mr-0 ml-auto" style={{ borderColor: "var(--border)" }}>
                <Image src={hero.imagePathMobile} alt="hero preview mobile" fill className="object-cover" />
              </div>
            )}

            <div className="flex gap-2 flex-wrap justify-end">
              <input type="file" accept="image/*" ref={heroImageMobileRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "imageMobile"); }} />
              <input type="file" accept="video/mp4,video/webm" ref={heroVideoMobileRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "videoMobile"); }} />

              <button
                onClick={() => heroImageMobileRef.current?.click()}
                disabled={uploading !== null}
                className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
                style={{ borderColor: "var(--border)", color: "var(--text)" }}
              >
                {uploading === "imageMobile" ? "מעלה..." : "העלה תמונה"}
              </button>
              <div className="flex flex-col items-end gap-1">
                <button
                  onClick={() => heroVideoMobileRef.current?.click()}
                  disabled={uploading !== null}
                  className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
                  style={{ borderColor: "var(--border)", color: "var(--text)" }}
                >
                  {uploading === "videoMobile" ? "מעלה..." : "העלה וידאו"}
                </button>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>MP4 בלבד (לא MOV)</span>
              </div>
              {(hero.imagePathMobile || hero.videoPathMobile) && (
                <button
                  onClick={() => setHero((h) => ({ ...h, imagePathMobile: "", videoPathMobile: "" }))}
                  className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70"
                  style={{ borderColor: "var(--maroon)", color: "var(--maroon)" }}
                >
                  הסר
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Contact links ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-4 text-right" style={{ color: "var(--text)" }}>קישורי צור קשר</h2>
        <div className="flex flex-col gap-3">
          {[
            { key: "whatsapp",  label: "מספר WhatsApp",        placeholder: "972501234567",                 hint: "ספרות בלבד, כולל קידומת מדינה (ללא +)" },
            { key: "instagram", label: "קישור Instagram",       placeholder: "https://instagram.com/...",    hint: "" },
            { key: "tiktok",    label: "קישור TikTok",          placeholder: "https://tiktok.com/@...",      hint: "" },
            { key: "email",     label: "כתובת אימייל",          placeholder: "contact@example.com",         hint: "" },
          ].map((f) => (
            <div key={f.key} className="flex flex-col gap-1">
              <label className="text-sm text-right" style={{ color: "var(--text-muted)" }}>
                {f.label}
                {f.hint && <span className="text-xs mr-2 opacity-60">{f.hint}</span>}
              </label>
              <input
                type="text"
                value={contact[f.key as keyof typeof contact]}
                onChange={(e) => setContact((c) => ({ ...c, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                className="px-4 py-2.5 rounded-xl border text-right outline-none text-sm"
                style={inputStyle}
              />
            </div>
          ))}
        </div>
        <p className="text-xs mt-3 text-right" style={{ color: "var(--text-muted)" }}>
          השאר ריק כדי להסתיר כפתור מסוים
        </p>
      </section>

      {/* ── Size guide images ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>תמונות מדריך מידות</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          ניתן להוסיף מספר תמונות — יוצגו בחלון מדריך המידות עם אפשרות ניווט ביניהן
        </p>

        {sizeGuideImages.length > 0 && (
          <div className="flex flex-wrap gap-3 mb-4">
            {sizeGuideImages.map((url, i) => (
              <div key={i} className="relative w-28 rounded-xl overflow-hidden border" style={{ borderColor: "var(--border)", background: "#fff" }}>
                <Image src={url} alt={`מדריך מידות ${i + 1}`} width={200} height={300} className="w-full h-auto" />
                <button
                  onClick={() => setSizeGuideImages((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
                  style={{ background: "var(--maroon)", color: "#fff" }}
                  title="הסר תמונה"
                >
                  ✕
                </button>
                <div className="absolute bottom-1 left-0 right-0 text-center">
                  <span className="text-xs font-bold px-1.5 py-0.5 rounded" style={{ background: "rgba(0,0,0,0.5)", color: "#fff" }}>
                    {i + 1}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <input type="file" accept="image/*" ref={sizeGuideRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "sizeGuide"); }} />

        <div className="flex gap-2 justify-end">
          {sizeGuideImages.length > 0 && (
            <button
              onClick={() => setSizeGuideImages([])}
              className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70"
              style={{ borderColor: "var(--maroon)", color: "var(--maroon)" }}
            >
              נקה הכל
            </button>
          )}
          <button
            onClick={() => sizeGuideRef.current?.click()}
            disabled={uploading !== null}
            className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
            style={{ borderColor: "var(--border)", color: "var(--text)" }}
          >
            {uploading === "sizeGuide" ? "מעלה..." : "+ הוסף תמונה"}
          </button>
        </div>
      </section>

      {/* ── Care instructions ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>תמונת הוראות כביסה (ברירת מחדל)</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          מוצגת בכפתור ״הוראות כביסה״ בכל מוצר שלא הועלתה לו תמונה משלו. תמונה למוצר מסוים מעלים בעריכת המוצר, בלשונית ״הוראות כביסה״.
          כשאין תמונה כאן ולמוצר אין תמונה משלו, הכפתור לא מוצג.
        </p>
        {careImage && (
          <div className="w-48 mr-0 ml-auto mb-4 rounded-xl overflow-hidden border" style={{ borderColor: "var(--border)", background: "#fff" }}>
            <Image src={careImage} alt="הוראות כביסה" width={400} height={400} className="w-full h-auto" />
          </div>
        )}
        <input type="file" accept="image/*" ref={careGuideRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) uploadFile(e.target.files[0], "careGuide"); e.target.value = ""; }} />
        <div className="flex gap-2 justify-end">
          {careImage && (
            <button
              onClick={() => setCareImage("")}
              className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70"
              style={{ borderColor: "var(--maroon)", color: "var(--maroon)" }}
            >
              הסר תמונה
            </button>
          )}
          <button
            onClick={() => careGuideRef.current?.click()}
            disabled={uploading !== null}
            className="px-4 py-2 rounded-xl border text-sm transition-opacity hover:opacity-70 disabled:opacity-40"
            style={{ borderColor: "var(--border)", color: "var(--text)" }}
          >
            {uploading === "careGuide" ? "מעלה..." : careImage ? "החלף תמונה" : "+ העלה תמונה"}
          </button>
        </div>
      </section>

      {/* ── Size chart ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center justify-between mb-4">
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <div
              className="relative w-11 h-6 rounded-full transition-colors"
              style={{ background: showSizeChart ? "var(--green)" : "var(--border)" }}
              onClick={() => setShowSizeChart(v => !v)}
            >
              <div
                className="absolute top-1 w-4 h-4 bg-white rounded-full transition-transform shadow"
                style={{ transform: showSizeChart ? "translateX(-24px)" : "translateX(-4px)" }}
              />
            </div>
            <span className="text-sm" style={{ color: "var(--text-muted)" }}>
              {showSizeChart ? "מוצגת בעמוד המוצר" : "מוסתרת מעמוד המוצר"}
            </span>
          </label>
          <h2 className="font-bold text-lg text-right" style={{ color: "var(--text)" }}>טבלת מידות (ס&quot;מ)</h2>
        </div>
        <table className="w-full text-sm text-center">
          <thead>
            <tr style={{ color: "var(--text-muted)" }}>
              <th className="py-2">מידה</th>
              <th className="py-2">חזה</th>
              <th className="py-2">מותן</th>
              <th className="py-2">אורך</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {sizes.map((row, i) => (
              <tr key={i} className="border-t" style={{ borderColor: "var(--border)" }}>
                <td className="py-2">
                  <input
                    type="text"
                    value={row.size}
                    maxLength={MAX_SIZE_LABEL}
                    onChange={(e) => setSizes((prev) => prev.map((r, j) => j === i ? { ...r, size: e.target.value } : r))}
                    className="w-20 px-2 py-1 rounded-lg border text-center outline-none text-sm font-bold"
                    style={inputStyle}
                  />
                </td>
                {(["chest", "waist", "length"] as const).map((col) => (
                  <td key={col} className="py-2">
                    <input
                      type="number"
                      value={sizes[i][col]}
                      onChange={(e) => setSizes((prev) => prev.map((r, j) => j === i ? { ...r, [col]: Number(e.target.value) } : r))}
                      className="w-16 px-2 py-1 rounded-lg border text-center outline-none text-sm"
                      style={inputStyle}
                    />
                  </td>
                ))}
                <td className="py-2">
                  <button
                    onClick={() => setSizes((prev) => prev.filter((_, j) => j !== i))}
                    className="px-2 py-1 rounded-lg text-xs border"
                    style={{ borderColor: "#f5e8e8", color: "var(--maroon)" }}
                    title="הסר שורה"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-end mt-3">
          <button
            onClick={() => setSizes((prev) => [...prev, { size: "", chest: 0, waist: 0, length: 0 }])}
            className="px-3 py-1.5 rounded-xl border text-sm transition-opacity hover:opacity-70"
            style={{ borderColor: "var(--border)", color: "var(--text)" }}
          >
            + הוסף שורה
          </button>
        </div>
      </section>

      {/* ── Size presets ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>ערכות מידות</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          ערכות למילוי מהיר של מידות מוצר. בעריכת מוצר לוחצים על שם הערכה והמידות שלה מתווספות לצבע.
          המידות חופשיות — &quot;42&quot; לנעליים, &quot;34/32&quot; למכנסיים.
        </p>
        <div className="flex flex-col gap-3">
          {sizePresets.map((preset, i) => (
            <div key={i} className="flex items-center gap-2">
              <button
                onClick={() => setSizePresets((prev) => prev.filter((_, j) => j !== i))}
                className="px-2 py-1.5 rounded-lg text-xs border flex-shrink-0"
                style={{ borderColor: "#f5e8e8", color: "var(--maroon)" }}
                title="הסר ערכה"
              >
                ✕
              </button>
              <input
                type="text"
                value={preset.sizes.join(", ")}
                onChange={(e) => setSizePresets((prev) => prev.map((r, j) => j === i ? { ...r, sizes: e.target.value.split(",").map((x) => x.trim()) } : r))}
                placeholder="36, 37, 38, 39"
                className="flex-1 px-3 py-2 rounded-xl border text-right outline-none text-sm"
                style={inputStyle}
              />
              <input
                type="text"
                value={preset.name}
                onChange={(e) => setSizePresets((prev) => prev.map((r, j) => j === i ? { ...r, name: e.target.value } : r))}
                placeholder="שם הערכה"
                className="w-36 px-3 py-2 rounded-xl border text-right outline-none text-sm font-bold"
                style={inputStyle}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end mt-3">
          <button
            onClick={() => setSizePresets((prev) => [...prev, { name: "", sizes: [] }])}
            className="px-3 py-1.5 rounded-xl border text-sm transition-opacity hover:opacity-70"
            style={{ borderColor: "var(--border)", color: "var(--text)" }}
          >
            + הוסף ערכה
          </button>
        </div>
      </section>

      {/* ── Shipping / payment info box (shown on product page) ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>תיבת משלוח ותשלום</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          הטקסט המוצג בתיבה מתחת לכפתורי הקנייה בעמוד המוצר
        </p>
        <textarea
          value={shippingInfoText}
          onChange={(e) => setShippingInfoText(e.target.value)}
          placeholder={"משלוח עד הבית - ₪40\nמשלוח לנקודת איסוף - ₪25\n\nתשלום מאובטח דרך HYP"}
          rows={6}
          className="w-full px-4 py-3 rounded-xl border text-right outline-none resize-none"
          style={inputStyle}
        />
      </section>

      {/* ── Self pickup instructions (shown at checkout) ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>איסוף עצמי</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          הטקסט המוצג בעמוד התשלום כשבוחרים איסוף עצמי, מתחת למפה של {SELF_PICKUP_LOCATION.name}, {SELF_PICKUP_LOCATION.city}. השאר ריק להצגת טקסט ברירת המחדל.
        </p>
        <textarea
          value={selfPickupText}
          onChange={(e) => setSelfPickupText(e.target.value)}
          placeholder={SELF_PICKUP_DEFAULT_TEXT}
          rows={7}
          className="w-full px-4 py-3 rounded-xl border text-right outline-none resize-y"
          style={inputStyle}
        />
      </section>

      {/* ── Order confirmation "what's next" steps ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>שלבי הזמנה (מה הלאה?)</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          הטקסטים המוצגים בתיבת &quot;מה הלאה?&quot; בעמוד אישור ההזמנה. השלב השלישי משתנה לפי סוג המשלוח.
        </p>
        <div className="flex flex-col gap-3">
          {([
            ["step1", "שלב 1 — ההזמנה התקבלה"],
            ["step2", "שלב 2 — אריזה ומשלוח"],
            ["step3Home", "שלב 3 — משלוח עד הבית"],
            ["step3Epost", "שלב 3 — נקודת איסוף (EPOST)"],
            ["step3Self", "שלב 3 — איסוף עצמי"],
          ] as const).map(([key, label]) => (
            <div key={key}>
              <label className="block text-xs font-medium mb-1 text-right" style={{ color: "var(--text-muted)" }}>{label}</label>
              <input
                type="text"
                value={orderSteps[key]}
                onChange={(e) => setOrderSteps((prev) => ({ ...prev, [key]: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl border text-right outline-none"
                style={inputStyle}
              />
            </div>
          ))}
        </div>
      </section>

      {/* ── Admin phone numbers ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>מספרי טלפון למנהלים</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          מספרים אלו יכולים להתחבר לניהול האתר באמצעות קוד חד-פעמי שיישלח ב-SMS.
          סמנו &quot;הודעות על הזמנות&quot; כדי שהמספר יקבל SMS על כל הזמנה חדשה. אם לא סומן אף מספר, ההודעות נשלחות למספר ברירת המחדל של האתר.
          מספר עם &quot;אנליטיקס בלבד&quot; (למשל מנהל הקמפיינים) רואה רק את עמוד האנליטיקס — בלי הזמנות, לקוחות או הגדרות. שינוי גישה חל מההתחברות הבאה של המספר.
        </p>

        <div className="flex flex-col gap-2 mb-4">
          {phones.length === 0 && (
            <p className="text-sm text-right" style={{ color: "var(--text-muted)" }}>אין מספרים נוספים עדיין</p>
          )}
          {phones.map((p) => (
            <div key={p.id} className="flex items-center justify-between px-4 py-3 rounded-xl border" style={{ borderColor: "var(--border)" }}>
              <div className="flex items-center gap-4">
                <button onClick={() => deletePhone(p.id)} className="text-xs hover:opacity-70" style={{ color: "var(--maroon)" }}>מחק</button>
                <select
                  value={p.role}
                  onChange={(e) => changeRole(p.id, e.target.value as AdminPhone["role"])}
                  aria-label="גישה"
                  className="text-xs px-2 py-1 rounded-lg border outline-none"
                  style={inputStyle}
                >
                  <option value="admin">ניהול מלא</option>
                  <option value="analytics">אנליטיקס בלבד</option>
                </select>
                {p.role === "admin" && (
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: "var(--text-muted)" }}>
                    <input
                      type="checkbox"
                      checked={p.orderSms}
                      onChange={(e) => toggleOrderSms(p.id, e.target.checked)}
                    />
                    הודעות על הזמנות
                  </label>
                )}
              </div>
              <span className="font-medium text-right" style={{ color: "var(--text)" }}>
                {p.phone}{p.label ? ` — ${p.label}` : ""}
              </span>
            </div>
          ))}
        </div>

        {phoneError && (
          <p className="text-sm text-right mb-2" style={{ color: "var(--maroon)" }}>{phoneError}</p>
        )}

        <div className="flex gap-2">
          <button
            onClick={addPhone}
            className="px-4 py-2.5 rounded-xl font-medium text-sm transition-opacity hover:opacity-70 flex-shrink-0"
            style={{ background: "var(--text)", color: "var(--cream)" }}
          >
            הוסף
          </button>
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as AdminPhone["role"])}
            aria-label="גישה"
            className="px-3 py-2.5 rounded-xl border outline-none text-sm flex-shrink-0"
            style={inputStyle}
          >
            <option value="admin">ניהול מלא</option>
            <option value="analytics">אנליטיקס בלבד</option>
          </select>
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="תיאור (אופציונלי)"
            className="w-32 px-4 py-2.5 rounded-xl border text-right outline-none text-sm"
            style={inputStyle}
          />
          <input
            type="tel"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addPhone(); }}
            placeholder="מספר טלפון חדש..."
            className="flex-1 px-4 py-2.5 rounded-xl border text-right outline-none text-sm"
            style={inputStyle}
          />
        </div>
      </section>

      {/* ── Search engines (SEO) ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-1 text-right" style={{ color: "var(--text)" }}>תצוגה בגוגל</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          הכותרת והתיאור שגוגל מציג לאתר בתוצאות החיפוש, וגם בשיתוף קישור בוואטסאפ ובאינסטגרם. השאר ריק לטקסט ברירת המחדל.
          גוגל מתעדכן רק כשהוא סורק את האתר מחדש, בדרך כלל תוך כמה ימים.
        </p>
        <div className="flex flex-col gap-3">
          {([
            ["title", "כותרת", SEO_TITLE_LIMIT],
            ["description", "תיאור", SEO_DESCRIPTION_LIMIT],
          ] as const).map(([key, label, limit]) => {
            const length = seo[key].trim().length;
            const props = {
              value: seo[key],
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setSeo((s) => ({ ...s, [key]: e.target.value })),
              placeholder: SEO_DEFAULTS[key],
              className: "w-full px-4 py-2.5 rounded-xl border text-right outline-none text-sm resize-y",
              style: inputStyle,
            };
            return (
              <div key={key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: length > limit ? "var(--maroon)" : "var(--text-muted)" }}>
                    {length}/{limit}{length > limit ? " — גוגל יקצר" : ""}
                  </span>
                  <label className="text-sm text-right" style={{ color: "var(--text-muted)" }}>{label}</label>
                </div>
                {key === "title" ? <input type="text" {...props} /> : <textarea rows={3} {...props} />}
              </div>
            );
          })}
        </div>
        {/* Rough preview of the search result, in Google's own colours. */}
        <div className="mt-4 p-4 rounded-xl border text-right" style={{ borderColor: "var(--border)", background: "#fff" }} dir="rtl">
          <div className="text-xs mb-1" style={{ color: "#4d5156" }}>swebo.co.il</div>
          <div className="text-lg leading-snug truncate" style={{ color: "#1a0dab" }}>{seo.title.trim() || SEO_DEFAULTS.title}</div>
          <div className="text-sm leading-snug line-clamp-2" style={{ color: "#4d5156" }}>{seo.description.trim() || SEO_DEFAULTS.description}</div>
        </div>
      </section>

      {/* ── Legal pages ── */}
      <section className="rounded-2xl border p-6 mb-6" style={{ borderColor: "var(--border)" }}>
        <h2 className="font-bold text-lg mb-4 text-right" style={{ color: "var(--text)" }}>דפים משפטיים</h2>
        <p className="text-xs text-right mb-4" style={{ color: "var(--text-muted)" }}>
          השאר ריק להצגת תוכן ברירת המחדל. שמור כדי לעדכן את הדפים.
        </p>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-right" style={{ color: "var(--text-muted)" }}>
              מדיניות פרטיות — <a href="/privacy" target="_blank" className="underline hover:opacity-70">/privacy</a>
            </label>
            <textarea
              value={legal.privacy}
              onChange={(e) => setLegal((l) => ({ ...l, privacy: e.target.value }))}
              placeholder="השאר ריק להצגת תוכן ברירת המחדל..."
              rows={8}
              className="w-full px-4 py-3 rounded-xl border text-right outline-none text-sm resize-y"
              style={inputStyle}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-right" style={{ color: "var(--text-muted)" }}>
              תנאי שימוש — <a href="/terms" target="_blank" className="underline hover:opacity-70">/terms</a>
            </label>
            <textarea
              value={legal.terms}
              onChange={(e) => setLegal((l) => ({ ...l, terms: e.target.value }))}
              placeholder="השאר ריק להצגת תוכן ברירת המחדל..."
              rows={8}
              className="w-full px-4 py-3 rounded-xl border text-right outline-none text-sm resize-y"
              style={inputStyle}
            />
          </div>
        </div>
      </section>

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full py-3 rounded-xl font-bold transition-opacity disabled:opacity-50"
        style={{ background: saved ? "var(--green)" : "var(--text)", color: "var(--cream)" }}
      >
        {saved ? "נשמר!" : saving ? "שומר..." : "שמור הגדרות"}
      </button>
    </div>
    {confirmState && (
      <ConfirmModal
        message={confirmState.message}
        confirmLabel={confirmState.message.includes("מחק") ? "מחק" : "הסר"}
        danger
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    )}
    </>
  );
}
