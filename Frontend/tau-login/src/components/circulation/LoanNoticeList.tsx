import { useNavigate } from "react-router-dom";
import { noticeText, type Notice } from "@/features/circulation/api";

/** Loan notices for the header bell; opening one leads to the reader's card and loans. */
export default function LoanNoticeList({ items, onRead, onOpen }: { items: Notice[]; onRead: (ids: number[]) => void; onOpen: () => void }) {
  const navigate = useNavigate();
  return items.map((n) => {
    const text = noticeText(n);
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => { if (!n.read) onRead([n.id]); onOpen(); navigate("/profile?tab=card"); }}
        className={`w-full text-left px-3 py-2 flex items-start gap-3 hover:bg-slate-50 ${n.read ? "opacity-75" : ""}`}
      >
        <span className={`mt-1.5 w-2 h-2 shrink-0 rounded-full ${n.read ? "bg-slate-300" : n.kind === "overdue" ? "bg-rose-600" : "bg-emerald-500"}`} />
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-slate-800">{text.title}</span>
          <span className="block text-xs text-slate-500 mt-0.5 break-words">{text.body}</span>
        </span>
      </button>
    );
  });
}
