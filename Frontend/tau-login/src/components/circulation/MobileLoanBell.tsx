import { useEffect, useRef, useState } from "react";
import { useLoanNotices } from "@/features/circulation/useLoanNotices";
import { t } from "@/shared/i18n";
import LoanNoticeList from "./LoanNoticeList";

/** The desktop toolbar with its bell is hidden on phones, so the mobile bar has its own. */
export default function MobileLoanBell() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { items, unread, read, clear } = useLoanNotices();
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={t("header.notifications.label")} aria-expanded={open} onClick={() => setOpen(!open)} className="relative p-3 rounded-md hover:bg-slate-100">
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 1 0-12 0v3c0 .7-.3 1.3-1 2l-1 1h16l-1-1c-.7-.7-1-1.3-1-2V8M10 19h4" /></svg>
        {unread ? <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-emerald-500" /> : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 w-[min(20rem,calc(100vw-2rem))] max-h-96 overflow-auto rounded-md border bg-white shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-sm font-medium">{t("header.notifications.title")}</span>
            {items.length ? <button type="button" className="rounded border px-2 py-1 text-xs" onClick={clear}>{t("header.notifications.clear")}</button> : null}
          </div>
          {items.length ? <LoanNoticeList items={items} onRead={read} onOpen={() => setOpen(false)} /> : <div className="p-4 text-sm text-slate-500">{t("header.notifications.empty")}</div>}
        </div>
      ) : null}
    </div>
  );
}
