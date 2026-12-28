import { useState } from "react";
import { circulation, errorText, tc, type Copy, type CopyStatus } from "@/features/circulation/api";
import { usePaged } from "@/features/circulation/usePaged";
import CopyForm from "@/components/circulation/CopyForm";
import LabelPrint from "@/components/circulation/LabelPrint";
import { Btn, Empty, Message, type MessageData } from "@/components/circulation/ui";

const FILTERS = ["all", "available", "on_loan", "lost", "written_off"] as const;

export default function CopiesPage() {
  const [status, setStatus] = useState<(typeof FILTERS)[number]>("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<Map<number, Copy>>(new Map());
  const [printing, setPrinting] = useState<Copy[] | null>(null);
  const [message, setMessage] = useState<MessageData | null>(null);
  const list = usePaged((limit, offset) => circulation.copies({ q, status: status === "all" ? undefined : status, limit, offset }), [status, q]);

  const searchLabel = `${tc("copy.bookTitle")}, ${tc("copy.barcode").toLowerCase()}`;
  const toggle = (copy: Copy) => setChosen((old) => { const next = new Map(old); if (!next.delete(copy.id)) next.set(copy.id, copy); return next; });
  const change = async (copy: Copy, next: CopyStatus) => {
    setMessage(null);
    try { await circulation.updateCopy(copy.id, { status: next }); list.reload(); } catch (e) { setMessage({ tone: "error", text: errorText(e) }); }
  };

  return (
    <div>
      <div className="circ-head"><h2>{tc("copy.title")} <small>{list.total}</small></h2>
        <div className="circ-row">{chosen.size ? <Btn onClick={() => setPrinting([...chosen.values()])}>{tc("copy.printSelected", { n: chosen.size })}</Btn> : null}<Btn kind="primary" onClick={() => { setAdding(true); setMessage(null); }}>{tc("copy.add")}</Btn></div>
      </div>
      {adding ? <CopyForm onCancel={() => setAdding(false)} onSaved={(copies) => {
        setAdding(false);
        setChosen(new Map(copies.map((c) => [c.id, c])));
        setMessage({ tone: "ok", text: tc("copy.created", { n: copies.length }) });
        setPrinting(copies);
        list.reload();
      }} /> : null}
      <div className="circ-filters">
        <div className="circ-switch" role="group">{FILTERS.map((s) => <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>{tc(`copy.status.${s}`)}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}><input type="search" aria-label={searchLabel} placeholder={searchLabel} value={text} maxLength={100} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQ(""); }} /><Btn type="submit">{tc("common.search")}</Btn></form>
      </div>
      <Message message={list.error ? { tone: "error", text: list.error } : message} />
      {list.items.length ? (
        <div className="circ-table"><table>
          <thead><tr><th><span className="sr-only">{tc("copy.select")}</span></th><th>{tc("loans.book")}</th><th>{tc("copy.barcode")}</th><th>{tc("copy.inventory")}</th><th>{tc("copy.location")}</th><th>{tc("copy.statusLabel")}</th><th>{tc("label.one")}</th></tr></thead>
          <tbody>{list.items.map((copy) => (
            <tr key={copy.id}>
              <td><input type="checkbox" aria-label={`${tc("copy.select")}: ${copy.barcode}`} checked={chosen.has(copy.id)} onChange={() => toggle(copy)} /></td>
              <td><strong>{copy.book.title}</strong><small>{copy.book.authors.join(", ")}</small></td>
              <td className="tabular-nums">{copy.barcode}</td><td>{copy.inventory_number}</td><td>{copy.location}</td>
              <td>{copy.loan ? <span className="circ-badge is-soon">{tc("copy.status.on_loan")}: {copy.loan.reader.full_name}</span> : (
                <select aria-label={`${tc("copy.statusLabel")}: ${copy.barcode}`} value={copy.status} onChange={(e) => void change(copy, e.target.value as CopyStatus)}>
                  {(["available", "lost", "written_off"] as const).map((s) => <option key={s} value={s}>{tc(`copy.status.${s}`)}</option>)}
                </select>
              )}</td>
              <td><Btn aria-label={`${tc("common.print")}: ${copy.barcode}`} onClick={() => setPrinting([copy])}>{tc("common.print")}</Btn></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <Empty>{list.loading ? tc("common.loading") : tc(q || status !== "all" ? "copy.emptySearch" : "copy.empty")}</Empty>}
      {list.hasMore ? <Btn onClick={list.more} disabled={list.loading}>{tc("common.more")}</Btn> : null}
      {printing ? <LabelPrint copies={printing} onClose={() => setPrinting(null)} /> : null}
    </div>
  );
}
