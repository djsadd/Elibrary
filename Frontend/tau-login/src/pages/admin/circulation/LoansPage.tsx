import { useState } from "react";
import { circulation, dateText, downloadReport, errorText, tc, type Loan, type LoanState } from "@/features/circulation/api";
import { usePaged } from "@/features/circulation/usePaged";
import { Btn, DueBadge, Empty, Message, type MessageData } from "@/components/circulation/ui";

const STATES: LoanState[] = ["active", "overdue", "closed", "all"];

export default function LoansPage() {
  const [state, setState] = useState<LoanState>("active");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [message, setMessage] = useState<MessageData | null>(null);
  const [busy, setBusy] = useState(false);
  const list = usePaged((limit, offset) => circulation.loans({ state, q, limit, offset }), [state, q]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try { await work(); list.reload(); } catch (e) { setMessage({ tone: "error", text: errorText(e) }); } finally { setBusy(false); }
  };
  const lost = (loan: Loan) => { if (window.confirm(tc("loans.confirmLost", { book: loan.book.title }))) void run(() => circulation.lost(loan.id)); };

  return (
    <div>
      <div className="circ-head"><h2>{tc("loans.title")} <small>{list.total}</small></h2><Btn onClick={() => run(() => downloadReport("debtors"))} disabled={busy}>{tc("loans.exportDebtors")}</Btn></div>
      <div className="circ-filters">
        <div className="circ-switch" role="group">{STATES.map((s) => <button key={s} type="button" aria-pressed={state === s} onClick={() => setState(s)}>{tc(`loans.states.${s}`)}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}><input type="search" aria-label={tc("loans.search")} placeholder={tc("loans.search")} value={text} maxLength={100} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQ(""); }} /><Btn type="submit">{tc("common.search")}</Btn></form>
      </div>
      <Message message={list.error ? { tone: "error", text: list.error } : message} />
      {list.items.length ? (
        <div className="circ-table"><table>
          <thead><tr><th>{tc("loans.reader")}</th><th>{tc("loans.book")}</th><th>{tc("loan.issued")}</th><th>{tc("loan.due")}</th><th>{tc("copy.statusLabel")}</th><th>{tc("loans.actions")}</th></tr></thead>
          <tbody>{list.items.map((loan) => (
            <tr key={loan.id}>
              <td><strong>{loan.reader.full_name}</strong><small>{loan.reader.group_name}</small></td>
              <td><strong>{loan.book.title}</strong><small>{loan.copy.barcode}</small></td>
              <td>{dateText(loan.issued_at)}</td><td>{dateText(loan.due_date)}</td><td><DueBadge loan={loan} /></td>
              <td>{loan.returned_at ? null : <div className="circ-row">
                <Btn onClick={() => run(() => circulation.giveBack(loan.copy.barcode))} disabled={busy}>{tc("loans.accept")}</Btn>
                {loan.renewals_left ? <Btn onClick={() => run(() => circulation.renew(loan.id))} disabled={busy}>{tc("loans.renew")}</Btn> : null}
                <Btn kind="danger" onClick={() => lost(loan)} disabled={busy}>{tc("loans.lost")}</Btn>
              </div>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <Empty>{list.loading ? tc("common.loading") : tc("loans.empty")}</Empty>}
      {list.hasMore ? <Btn onClick={list.more} disabled={list.loading}>{tc("common.more")}</Btn> : null}
    </div>
  );
}
