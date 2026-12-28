import { useEffect, useRef, useState, type FormEvent } from "react";
import { cardNumberText, circulation, dateText, errorText, roleText, tc, type BookInfo, type Copy, type Loan, type Reader, type ReaderDetails } from "@/features/circulation/api";
import CopyForm from "@/components/circulation/CopyForm";
import LabelSheet from "@/components/circulation/LabelSheet";
import LibraryCardDocument from "@/components/circulation/LibraryCardDocument";
import PrintLayer from "@/components/circulation/PrintLayer";
import { Btn, DueBadge, Empty, Message, type MessageData } from "@/components/circulation/ui";

/** Names and IINs are searched for; everything else is a scanned code (including one typed in a Kazakh layout). */
function isReaderQuery(text: string): boolean {
  if (/^\d{12}$/.test(text)) return true;
  if (/^["әіңғ,.үұқ]+$/i.test(text)) return false;
  return text.length >= 2 && !/\d/.test(text);
}

export default function DeskPage() {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<MessageData | null>(null);
  const [reader, setReader] = useState<ReaderDetails | null>(null);
  const [found, setFound] = useState<Reader[] | null>(null);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [adding, setAdding] = useState<{ code: string; book: BookInfo | null } | null>(null);
  const [printing, setPrinting] = useState<"card" | "label" | null>(null);

  // A scanner types into the focused field, so focus returns here after every action.
  useEffect(() => { if (!busy && !adding && !printing) input.current?.focus(); }, [busy, adding, printing]);

  const run = async (work: () => Promise<MessageData | null | void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      setMessage((await work()) ?? null);
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const openReader = async (id: number) => { setReader(await circulation.reader(id)); setFound(null); };
  const refreshReader = async () => { if (reader) setReader(await circulation.reader(reader.user_id)); };

  const accept = async (barcode: string): Promise<MessageData> => {
    const loan = await circulation.giveBack(barcode);
    setCopy(null);
    await refreshReader();
    const done = tc("desk.returnedOk", { book: loan.book.title, reader: loan.reader.full_name });
    return { tone: "ok", text: loan.days_overdue ? `${done} ${tc("desk.returnedLate", { n: loan.days_overdue })}` : done };
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    void run(async () => {
      setAdding(null);
      if (isReaderQuery(value)) {
        const readers = await circulation.findReaders(value);
        setText("");
        if (readers.length === 1) await openReader(readers[0].user_id);
        else setFound(readers);
        return readers.length ? null : { tone: "info", text: tc("desk.notFound") };
      }
      const scan = await circulation.scan(value);
      setText("");
      if (scan.type === "card") return openReader(scan.reader.user_id);
      if (scan.type === "copy") {
        if (scan.copy.loan && !reader) return accept(scan.copy.barcode);
        setCopy(scan.copy);
        return;
      }
      setCopy(null);
      setAdding(scan.type === "isbn" ? { code: "", book: scan.book } : { code: scan.code, book: null });
      return { tone: "info", text: scan.type === "isbn" ? tc("desk.isbn") : tc("desk.unknown", { code: scan.code }) };
    });
  };

  const issue = () => run(async () => {
    const loan = await circulation.issue(reader!.user_id, copy!.barcode);
    setCopy(null);
    await refreshReader();
    return { tone: "ok", text: tc("desk.issuedOk", { book: loan.book.title, date: dateText(loan.due_date) }) };
  });
  const renew = (loan: Loan) => run(async () => { await circulation.renew(loan.id); setCopy(null); await refreshReader(); return { tone: "ok", text: tc("my.renewed") }; });
  const formCard = () => run(async () => { await circulation.formCard(reader!.user_id); await refreshReader(); });
  const toggleBlock = () => {
    const blocking = reader!.card!.status === "active";
    const reason = blocking ? window.prompt(tc("desk.blockReason"), "") : "";
    if (reason === null) return;
    void run(async () => { await circulation.setCardStatus(reader!.user_id, blocking ? "blocked" : "active", reason.slice(0, 255) || undefined); await refreshReader(); });
  };

  return (
    <div className="circ-desk">
      <h2>{tc("desk.title")}</h2>
      <form className="circ-scan" onSubmit={submit}>
        <label htmlFor="circ-scan">{tc("desk.scanLabel")}</label>
        <div><input id="circ-scan" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={tc("desk.scanPlaceholder")} autoComplete="off" spellCheck={false} maxLength={100} /><Btn type="submit" kind="primary" disabled={busy}>{tc("common.search")}</Btn></div>
        <p className="circ-note">{tc("desk.help")}</p>
      </form>
      <Message message={message} />

      {adding ? (
        <CopyForm key={`${adding.code}:${adding.book?.id ?? ""}`} code={adding.code} book={adding.book} onCancel={() => { setAdding(null); setMessage(null); }}
          onSaved={(copies) => { setAdding(null); setCopy(copies[0]); setMessage({ tone: "ok", text: tc("copy.created", { n: copies.length }) }); }} />
      ) : null}

      {found?.length ? (
        <section className="circ-panel"><h3>{tc("desk.found")}: {found.length}</h3>
          <ul className="circ-results">{found.map((r) => (
            <li key={r.user_id}><button type="button" onClick={() => run(() => openReader(r.user_id))}><strong>{r.full_name || `#${r.user_id}`}</strong><span>{[r.group_name || roleText(r.role), r.iin_tail && tc("desk.iin", { n: r.iin_tail }), r.card ? cardNumberText(r.card.number) : tc("desk.noCard")].filter(Boolean).join(" · ")}</span></button></li>
          ))}</ul>
        </section>
      ) : null}

      <div className="circ-desk__columns">
        <section className="circ-panel">
          <h3>{tc("desk.reader")}</h3>
          {reader ? (
            <>
              <div className="circ-who"><strong>{reader.full_name || `#${reader.user_id}`}</strong><span>{[roleText(reader.role), reader.faculty, reader.group_name, reader.iin_tail && tc("desk.iin", { n: reader.iin_tail })].filter(Boolean).join(" · ")}</span></div>
              {!reader.is_active ? <p className="circ-message circ-message--error">{tc("desk.disabled")}</p> : null}
              {reader.card ? (
                <p className="circ-note">{cardNumberText(reader.card.number)}{reader.card.status === "blocked" ? <span className="circ-badge is-bad">{tc("card.blocked")}{reader.card.block_reason ? `: ${reader.card.block_reason}` : ""}</span> : null}</p>
              ) : <p className="circ-message circ-message--info">{tc("desk.noCard")}</p>}
              <div className="circ-row">
                {reader.card ? <><Btn onClick={() => setPrinting("card")}>{tc("card.print")}</Btn><Btn onClick={toggleBlock} disabled={busy}>{tc(reader.card.status === "active" ? "desk.block" : "desk.unblock")}</Btn></> : <Btn kind="primary" onClick={formCard} disabled={busy}>{tc("desk.formCard")}</Btn>}
                <Btn onClick={() => { setReader(null); setMessage(null); input.current?.focus(); }}>{tc("desk.change")}</Btn>
              </div>
              <h4>{tc("my.active")}: {reader.active.length}</h4>
              <ul className="circ-loans">{reader.active.map((loan) => (
                <li className="circ-loan" key={loan.id}>
                  <div className="circ-loan__main"><strong>{loan.book.title}</strong><span>{tc("loan.due")} {dateText(loan.due_date)} · {loan.copy.barcode}</span></div>
                  <DueBadge loan={loan} />
                  <Btn onClick={() => run(() => accept(loan.copy.barcode))} disabled={busy}>{tc("loans.accept")}</Btn>
                  {loan.renewals_left ? <Btn onClick={() => renew(loan)} disabled={busy}>{tc("loans.renew")}</Btn> : null}
                </li>
              ))}</ul>
            </>
          ) : <Empty>{tc("desk.noReader")}</Empty>}
        </section>

        <section className="circ-panel">
          <h3>{tc("desk.book")}</h3>
          {copy ? (
            <>
              <div className="circ-who"><strong>{copy.book.title}</strong><span>{[copy.book.authors.join(", "), copy.book.year].filter(Boolean).join(" · ")}</span></div>
              <p className="circ-note">{copy.barcode}{copy.inventory_number ? ` · ${copy.inventory_number}` : ""}{copy.location ? ` · ${copy.location}` : ""}</p>
              {copy.loan ? <p className="circ-message circ-message--info">{tc("desk.onLoan", { reader: copy.loan.reader.full_name })}</p> : <span className={`circ-badge ${copy.status === "available" ? "is-good" : "is-bad"}`}>{tc(`copy.status.${copy.status}`)}</span>}
              {!reader && copy.status === "available" ? <p className="circ-note">{tc("desk.chooseReader")}</p> : null}
              <div className="circ-row">
                {copy.loan ? <Btn kind="primary" onClick={() => run(() => accept(copy.barcode))} disabled={busy}>{tc("desk.accept")}</Btn> : null}
                {copy.status === "available" ? <Btn kind="primary" onClick={issue} disabled={busy || !reader?.card}>{tc("desk.issue")}</Btn> : null}
                <Btn onClick={() => setPrinting("label")}>{tc("copy.printLabels")}</Btn>
              </div>
            </>
          ) : <Empty>{tc("desk.noBook")}</Empty>}
        </section>
      </div>
      {printing === "label" && copy ? <LabelSheet copies={[copy]} onDone={() => setPrinting(null)} /> : null}
      {printing === "card" && reader?.card ? <PrintLayer onDone={() => setPrinting(null)}><LibraryCardDocument card={reader.card} /></PrintLayer> : null}
    </div>
  );
}
