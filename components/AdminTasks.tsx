"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ADMIN_TASKS_EVENT } from "@/lib/adminTasksClient";

/**
 * The admin's to-do notepad: a chat icon with a count of open notes, and a
 * panel listing them. The site writes every note (lib/adminTasks) when an
 * action leaves something to do outside it — a refund, HFD, a pickup; an
 * admin ticks it off once done.
 */

interface Task {
  id: string;
  kind: string;
  title: string;
  detail: string | null;
  href: string | null;
  doneAt: string | null;
  doneBy: string | null;
  createdAt: string;
}

const KIND_LABEL: Record<string, { label: string; bg: string; fg: string }> = {
  refund:          { label: "זיכוי",       bg: "#fdf2f2", fg: "#7f1d1d" },
  charge:          { label: "גבייה",       bg: "#eff6ff", fg: "#1e3a8a" },
  "exchange-diff": { label: "הפרש מחיר",   bg: "#eff6ff", fg: "#1e3a8a" },
  "hfd-open":      { label: "HFD",          bg: "#fffbeb", fg: "#92400e" },
  "hfd-update":    { label: "HFD",          bg: "#fffbeb", fg: "#92400e" },
  "hfd-cancel":    { label: "HFD",          bg: "#fffbeb", fg: "#92400e" },
  pickup:          { label: "איסוף",        bg: "#f0fdf4", fg: "#166534" },
};

function when(iso: string) {
  return new Date(iso).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function AdminTasks({ size = 22 }: { size?: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [tasks, setTasks] = useState<{ open: Task[]; done: Task[] } | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/tasks")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setTasks(d))
      .catch(() => {});
  }, []);

  // On every page, on return to the tab, every minute, and right after an
  // action that may add a note (some are written just after the reply, so
  // once more a few seconds later)
  useEffect(load, [load, pathname]);
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => { load(); clearTimeout(later); later = setTimeout(load, 4000); };
    const onFocus = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(load, 60_000);
    window.addEventListener(ADMIN_TASKS_EVENT, onChange);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer); clearTimeout(later);
      window.removeEventListener(ADMIN_TASKS_EVENT, onChange);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function toggle(task: Task, done: boolean) {
    setBusy(task.id);
    const res = await fetch(`/api/admin/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done }),
    }).catch(() => null);
    setBusy(null);
    if (res?.ok) load();
  }

  const count = tasks?.open.length ?? 0;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="relative p-2 rounded-lg hover:opacity-70"
        style={{ color: "var(--text)" }}
        aria-label={count > 0 ? `משימות פתוחות: ${count}` : "משימות"}
        title="משימות להשלמה מחוץ לאתר"
      >
        <svg width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
          <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
        </svg>
        {count > 0 && (
          <span
            className="absolute -top-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center"
            style={{ background: "var(--maroon)", color: "#fff" }}
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {/* Portalled to <body>: the sticky sidebar and top bar are stacking
          contexts, which would leave the page's own layered elements (the
          orders search bar, tab badges) painting over the panel */}
      {open && createPortal(
        <div className="fixed inset-0 z-[55] flex" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          {/* Opens from the left, opposite the menu */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="משימות להשלמה"
            dir="rtl"
            className="relative mr-auto w-full max-w-sm h-full flex flex-col border-r shadow-xl"
            style={{ background: "var(--cream)", borderColor: "var(--border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
              <div className="text-right">
                <h2 className="font-extrabold text-lg" style={{ color: "var(--text)" }}>משימות להשלמה</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>מה שנשאר לעשות מחוץ לאתר — HFD, זיכויים, איסופים</p>
              </div>
              <button onClick={() => setOpen(false)} className="p-1 hover:opacity-70" aria-label="סגור" style={{ color: "var(--text-muted)" }}>
                <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 flex flex-col gap-3">
              {!tasks ? (
                <p className="text-sm text-center py-10" style={{ color: "var(--text-muted)" }}>טוען...</p>
              ) : tasks.open.length === 0 ? (
                <p className="text-sm text-center py-10" style={{ color: "var(--text-muted)" }}>אין משימות פתוחות 🎉</p>
              ) : (
                tasks.open.map((t) => <TaskCard key={t.id} task={t} busy={busy === t.id} onToggle={toggle} onNavigate={() => setOpen(false)} />)
              )}

              {tasks && tasks.done.length > 0 && (
                <div className="mt-2">
                  <button onClick={() => setShowDone((v) => !v)} className="text-xs underline hover:opacity-70" style={{ color: "var(--text-muted)" }}>
                    {showDone ? "הסתר משימות שבוצעו" : `משימות שבוצעו (${tasks.done.length})`}
                  </button>
                  {showDone && (
                    <div className="flex flex-col gap-2 mt-3">
                      {tasks.done.map((t) => <TaskCard key={t.id} task={t} busy={busy === t.id} onToggle={toggle} onNavigate={() => setOpen(false)} />)}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}

function TaskCard({ task, busy, onToggle, onNavigate }: { task: Task; busy: boolean; onToggle: (t: Task, done: boolean) => void; onNavigate: () => void }) {
  const done = !!task.doneAt;
  const kind = KIND_LABEL[task.kind];
  return (
    <div
      className="flex gap-3 p-3 rounded-xl border text-right"
      style={{ borderColor: "var(--border)", background: done ? "transparent" : "var(--cream-dark)", opacity: done ? 0.6 : 1 }}
    >
      <input
        type="checkbox"
        className="w-5 h-5 mt-0.5 flex-shrink-0 cursor-pointer"
        checked={done}
        disabled={busy}
        onChange={(e) => onToggle(task, e.target.checked)}
        aria-label={done ? "החזר למשימות הפתוחות" : "סמן כבוצע"}
      />
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-start gap-2">
          <p className={`flex-1 text-sm font-bold ${done ? "line-through" : ""}`} style={{ color: "var(--text)" }}>{task.title}</p>
          {kind && (
            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold flex-shrink-0" style={{ background: kind.bg, color: kind.fg }}>{kind.label}</span>
          )}
        </div>
        {task.detail && <p className="text-xs" style={{ color: "var(--text-muted)" }}>{task.detail}</p>}
        <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--text-muted)" }}>
          <span>{when(task.createdAt)}</span>
          {done && <span>{task.doneBy === "auto" ? "נסגרה אוטומטית" : `בוצע ${when(task.doneAt!)}`}</span>}
          {task.href && (
            <Link href={task.href} onClick={onNavigate} className="underline hover:opacity-70 mr-auto" style={{ color: "var(--text)" }}>
              פתח ←
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
