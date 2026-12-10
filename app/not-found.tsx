import Link from "next/link";
import Header from "@/components/Header";
import NotFoundReporter from "@/components/NotFoundReporter";

export const metadata = { title: "העמוד לא נמצא", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <>
      <Header />
      <NotFoundReporter />
      <main id="main-content" className="max-w-lg mx-auto px-4 py-24 text-center" dir="rtl">
        <p className="text-6xl font-extrabold mb-4" style={{ color: "var(--text-muted)" }}>404</p>
        <h1 className="text-2xl font-extrabold mb-3" style={{ color: "var(--text)" }}>העמוד לא נמצא</h1>
        <p className="mb-8" style={{ color: "var(--text-muted)" }}>
          ייתכן שהמוצר כבר לא זמין או שהקישור השתנה.
        </p>
        <Link
          href="/"
          className="inline-block px-8 py-4 rounded-2xl font-bold transition-opacity hover:opacity-80"
          style={{ background: "var(--text)", color: "var(--cream)" }}
        >
          חזרה לחנות
        </Link>
      </main>
    </>
  );
}
