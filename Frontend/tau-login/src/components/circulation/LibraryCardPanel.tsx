import { useState } from "react";
import { circulation, dateText, errorText, tc, type CardInfo, type Loan } from "@/features/circulation/api";
import { useAsync, useLangVersion } from "@/pages/insights/shared";
import LibraryCardDocument from "./LibraryCardDocument";
import PrintLayer from "./PrintLayer";
import { Btn, DueBadge, Empty, Message, type MessageData } from "./ui";
import "@/styles/circulation.css";

function LoanLine({ loan, onRenew, busy }: { loan: Loan; onRenew?: () => void; busy?: boolean }) {
  return (
    <li className="circ-loan">
      <div className="circ-loan__main">
        <strong>{loan.book.title}</strong>
        <span>{[loan.book.authors.join(", "), loan.returned_at ? dateText(loan.returned_at) : `${tc("loan.due")} ${dateText(loan.due_date)}`].filter(Boolean).join(" · ")}</span>
      </div>
      <DueBadge loan={loan} />
      {onRenew ? <Btn onClick={onRenew} disabled={busy}>{tc("my.renew")}</Btn> : null}
    </li>
  );
}

/** Reader's own library card, books on loan and history (profile tab). */
export default function LibraryCardPanel() {
  useLangVersion();
  const { data, error, loading, reload } = useAsync(circulation.me, []);
  const [fresh, setFresh] = useState<CardInfo | null>(null);
  const [message, setMessage] = useState<MessageData | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ tone: "ok", text });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const form = () => run(async () => { setFresh((await circulation.formMyCard()).card); return null; });
  const renew = (loan: Loan) => run(async () => { await circulation.renewMine(loan.id); reload(); return tc("my.renewed"); });

  if (!data) return loading ? <Empty>{tc("common.loading")}</Empty> : <div className="circ"><Message message={{ tone: "error", text: errorText(new Error(error ?? "")) }} /><Btn onClick={reload}>{tc("common.retry")}</Btn></div>;
  const card = fresh ?? data.card;
  const rules = <p className="circ-note">{tc("card.rules", { n: data.rules.max_loans, d: data.rules.loan_days, r: data.rules.max_renewals })}</p>;

  if (!card) {
    return (
      <div className="circ circ-intro">
        <h2>{tc("card.introTitle")}</h2>
        <p>{tc("card.intro")}</p>
        {rules}
        <Btn kind="primary" onClick={form} disabled={busy}>{busy ? tc("card.creating") : tc("card.create")}</Btn>
        <Message message={message} />
      </div>
    );
  }
  return (
    <div className="circ circ-my">
      <section>
        <LibraryCardDocument card={card} />
        <p className="circ-note">{tc("card.hint")}</p>
        <div className="circ-row">
          <Btn kind="primary" onClick={() => setPrinting(true)}>{tc("card.print")}</Btn>
          <Btn onClick={form} disabled={busy}>{tc("card.refresh")}</Btn>
        </div>
      </section>
      <section>
        <Message message={message} />
        <h2>{tc("my.active")}</h2>
        {data.active.length ? (
          <ul className="circ-loans">{data.active.map((loan) => (
            <LoanLine key={loan.id} loan={loan} busy={busy} onRenew={loan.renewals_left > 0 && !loan.days_overdue && card.status === "active" ? () => renew(loan) : undefined} />
          ))}</ul>
        ) : <Empty>{tc("my.noActive")}</Empty>}
        {rules}
        <h2>{tc("my.history")}</h2>
        {data.history.length ? <ul className="circ-loans">{data.history.map((loan) => <LoanLine key={loan.id} loan={loan} />)}</ul> : <Empty>{tc("my.noHistory")}</Empty>}
      </section>
      {printing ? <PrintLayer onDone={() => setPrinting(false)}><LibraryCardDocument card={card} /></PrintLayer> : null}
    </div>
  );
}
