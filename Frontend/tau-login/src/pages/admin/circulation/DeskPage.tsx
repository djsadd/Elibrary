import { useEffect, useRef, useState, type FormEvent } from "react";
import { bookLine, cardNumberText, circulation, dateText, errorText, roleText, tc, type BookOption, type Copy, type Loan, type Reader, type ReaderDetails } from "@/features/circulation/api";
import CopyForm from "@/components/circulation/CopyForm";
import LabelPrint from "@/components/circulation/LabelPrint";
import LibraryCardDocument from "@/components/circulation/LibraryCardDocument";
import PrintLayer from "@/components/circulation/PrintLayer";
import { Btn, DueBadge, Empty, Message, ScanField, type MessageData } from "@/components/circulation/ui";

/** A scanner in a Kazakh keyboard layout types these characters instead of digits. */
const isLayoutScan = (text: string) => /^["әіңғ,.үұқ]+$/i.test(text);
/** Names and IINs are searched for; everything else is a scanned code. */
const isReaderQuery = (text: string) => /^\d{12}$/.test(text) || (text.length >= 2 && !isLayoutScan(text) && !/\d/.test(text));
const isTitleQuery = (text: string) => text.length >= 2 && !isLayoutScan(text) && /\p{L}{2}/u.test(text);
/** Codes the system made up: such a copy has no sticker yet. */
const needsLabel = (copy: Copy) => /^20\d{8}$/.test(copy.barcode);

/** Suggestions while typing. A scan ends with Enter and clears the field before the delay is over. */
function useSuggestions<T>(text: string, wanted: (q: string) => boolean, load: (q: string) => Promise<T[]>, onError: (e: unknown) => void) {
  const [found, setFound] = useState<{ q: string; items: T[] } | null>(null);
  const q = text.trim();
  const active = wanted(q);
  useEffect(() => {
    if (!active) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      load(q).then((items) => { if (!stale) setFound({ q, items }); }, (e) => { if (!stale) onError(e); });
    }, 300);
    return () => { stale = true; window.clearTimeout(timer); };
    // The callbacks only use stable setters and the API.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, active]);
  return active && found?.q === q ? found.items : null;
}

const findReaders = (q: string) => circulation.findReaders(q);
const findCopies = (q: string) => circulation.copies({ q, limit: 8 }).then((page) => page.items);
/** Books of the catalogue and KABIS that have no barcode yet. */
const findNewBooks = (q: string) => circulation.findBooks(q).then((books) => books.filter((b) => !b.copies));

export default function DeskPage() {
  const readerInput = useRef<HTMLInputElement>(null);
  const bookInput = useRef<HTMLInputElement>(null);
  const [readerText, setReaderText] = useState("");
  const [bookText, setBookText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<MessageData | null>(null);
  const [reader, setReader] = useState<ReaderDetails | null>(null);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [adding, setAdding] = useState<{ code: string; title: string; book: BookOption | null; note?: string; isbn?: string; manual?: boolean } | null>(null);
  const [printing, setPrinting] = useState<"card" | "label" | null>(null);
  const [labels, setLabels] = useState<Copy[]>([]);
  const fail = (e: unknown) => setMessage({ tone: "error", text: errorText(e) });
  const readers = useSuggestions<Reader>(readerText, isReaderQuery, findReaders, fail);
  const copies = useSuggestions<Copy>(bookText, isTitleQuery, findCopies, fail);
  const newBooks = useSuggestions<BookOption>(bookText, isTitleQuery, findNewBooks, fail);

  // A scanner types into the focused field: first the reader's step, then the book's.
  const readerId = reader?.user_id;
  useEffect(() => {
    if (!busy && !adding && !printing) (readerId || bookInput.current?.value ? bookInput : readerInput).current?.focus();
  }, [busy, adding, printing, readerId]);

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
  const openReader = async (id: number) => { setReader(await circulation.reader(id)); setReaderText(""); };
  const refreshReader = async () => { if (reader) setReader(await circulation.reader(reader.user_id)); };

  const accept = async (barcode: string): Promise<MessageData> => {
    const loan = await circulation.giveBack(barcode);
    setCopy(null);
    await refreshReader();
    const done = tc("desk.returnedOk", { book: loan.book.title, reader: loan.reader.full_name });
    return { tone: "ok", text: loan.days_overdue ? `${done} ${tc("desk.returnedLate", { n: loan.days_overdue })}` : done };
  };

  const openAdding = (code: string, title: string, book: BookOption | null, note?: string, more?: { isbn: string; manual: boolean }) => { setCopy(null); setBookText(""); setAdding({ code, title, book, note, ...more }); };

  // Either field accepts any scan, so a librarian never has to aim: a card opens the reader, a book opens the book.
  const submit = (e: FormEvent, step: "reader" | "book") => {
    e.preventDefault();
    const value = (step === "reader" ? readerText : bookText).trim();
    if (!value) return;
    void run(async () => {
      setAdding(null);
      if (step === "reader" && isReaderQuery(value)) {
        const items = await findReaders(value);
        return items.length === 1 ? openReader(items[0].user_id) : undefined; // several or none: the list below shows it
      }
      const scan = await circulation.scan(value);
      const clear = () => (step === "reader" ? setReaderText("") : setBookText(""));
      if (scan.type === "card") { clear(); return openReader(scan.reader.user_id); }
      if (scan.type === "copy") {
        clear();
        if (scan.copy.loan && !reader) return accept(scan.copy.barcode);
        setCopy(scan.copy);
        return;
      }
      if (scan.type === "isbn") {
        clear();
        openAdding("", "", scan.options.length === 1 ? scan.options[0] : null, tc(scan.options.length ? "desk.isbn" : "desk.isbnUnknown"), { isbn: scan.code, manual: !scan.options.length });
        return;
      }
      if (step === "reader") { clear(); return { tone: "info", text: tc("desk.cardUnknown", { code: scan.code }) }; }
      if (isTitleQuery(value)) {
        const [items, books] = await Promise.all([findCopies(value), findNewBooks(value)]);
        if (items.length === 1 && !books.length) { clear(); setCopy(items[0]); return; }
        if (items.length || books.length) return; // the lists below show them
        if (!/\d/.test(value)) { openAdding("", value, null, tc("desk.bookUnknown", { title: value })); return; }
      }
      openAdding(scan.code, "", null, tc("desk.unknown", { code: scan.code }));
    });
  };

  const issue = () => run(async () => {
    if (!reader!.card) await circulation.formCard(reader!.user_id);
    let loan: Loan;
    try {
      loan = await circulation.issue(reader!.user_id, copy!.barcode);
    } catch (e) {
      await refreshReader(); // the card may have been created even though the loan was refused
      throw e;
    }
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
      <p className="circ-note">{tc("desk.help")}</p>
      <Message message={message} />

      {adding ? (
        <CopyForm key={`${adding.code}:${adding.title}:${adding.isbn ?? ""}:${adding.book?.book_id ?? ""}:${adding.book?.kabis_id ?? ""}`} code={adding.code} title={adding.title} isbn={adding.isbn} manual={adding.manual} note={adding.note} book={adding.book} onCancel={() => { setAdding(null); setMessage(null); }}
          onSaved={(saved) => { setAdding(null); setCopy(saved[0]); setMessage({ tone: "ok", text: tc("copy.created", { n: saved.length }) }); if (needsLabel(saved[0])) { setLabels(saved); setPrinting("label"); } }} />
      ) : null}

      <div className="circ-desk__columns">
        <section className="circ-panel">
          <h3>1. {tc("desk.reader")}</h3>
          {reader ? (
            <>
              <div className="circ-who"><strong>{reader.full_name || `#${reader.user_id}`}</strong><span>{[roleText(reader.role), reader.faculty, reader.group_name, reader.iin_tail && tc("desk.iin", { n: reader.iin_tail })].filter(Boolean).join(" · ")}</span></div>
              {!reader.is_active ? <p className="circ-message circ-message--error">{tc("desk.disabled")}</p> : null}
              {reader.card ? (
                <p className="circ-note">{cardNumberText(reader.card.number)}{reader.card.status === "blocked" ? <span className="circ-badge is-bad">{tc("card.blocked")}{reader.card.block_reason ? `: ${reader.card.block_reason}` : ""}</span> : null}</p>
              ) : <p className="circ-message circ-message--info">{tc("desk.noCard")}</p>}
              <div className="circ-row">
                {reader.card ? <><Btn onClick={() => setPrinting("card")}>{tc("card.print")}</Btn><Btn onClick={toggleBlock} disabled={busy}>{tc(reader.card.status === "active" ? "desk.block" : "desk.unblock")}</Btn></> : <Btn kind="primary" onClick={formCard} disabled={busy}>{tc("desk.formCard")}</Btn>}
                <Btn onClick={() => { setReader(null); setMessage(null); }}>{tc("desk.change")}</Btn>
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
          ) : (
            <>
              <ScanField id="circ-reader" inputRef={readerInput} label={tc("desk.readerLabel")} placeholder={tc("desk.readerPlaceholder")} value={readerText} onChange={setReaderText} onSubmit={(e) => submit(e, "reader")} busy={busy} />
              {readers?.length ? (
                <ul className="circ-results" aria-label={tc("desk.found")}>{readers.map((r) => (
                  <li key={r.user_id}><button type="button" onClick={() => run(() => openReader(r.user_id))}><strong>{r.full_name || `#${r.user_id}`}</strong><span>{[r.group_name || roleText(r.role), r.iin_tail && tc("desk.iin", { n: r.iin_tail }), r.card ? cardNumberText(r.card.number) : tc("desk.noCard")].filter(Boolean).join(" · ")}</span></button></li>
                ))}</ul>
              ) : <Empty>{tc(readers ? "desk.notFound" : "desk.noReader")}</Empty>}
            </>
          )}
        </section>

        <section className="circ-panel">
          <h3>2. {tc("desk.book")}</h3>
          <ScanField id="circ-book" inputRef={bookInput} label={tc("desk.bookLabel")} placeholder={tc("desk.bookPlaceholder")} value={bookText} onChange={setBookText} onSubmit={(e) => submit(e, "book")} busy={busy} />
          {copies?.length ? (
            <ul className="circ-results" aria-label={tc("desk.book")}>{copies.map((c) => (
              <li key={c.id}><button type="button" onClick={() => { setCopy(c); setBookText(""); setAdding(null); setMessage(null); }}><strong>{c.book.title}</strong><span>{[c.book.authors.join(", "), c.barcode, tc(`copy.status.${c.status}`)].filter(Boolean).join(" · ")}</span></button></li>
            ))}</ul>
          ) : copies && newBooks && !newBooks.length ? <Empty>{tc("desk.searchNoCopies")}</Empty> : null}
          {newBooks?.length ? (
            <>
              <h4>{tc("desk.withoutCopies")}</h4>
              <ul className="circ-results" aria-label={tc("desk.withoutCopies")}>{newBooks.map((b) => (
                <li key={`${b.book_id}:${b.kabis_id}`}><button type="button" onClick={() => { setMessage(null); openAdding("", "", b); }}><strong>{b.title}</strong><span>{bookLine(b)}</span></button></li>
              ))}</ul>
            </>
          ) : null}
          {copy && !copies ? (
            <>
              <div className="circ-who"><strong>{copy.book.title}</strong><span>{[copy.book.authors.join(", "), copy.book.year].filter(Boolean).join(" · ")}</span></div>
              <p className="circ-note">{copy.barcode}{copy.inventory_number ? ` · ${copy.inventory_number}` : ""}{copy.location ? ` · ${copy.location}` : ""}</p>
              {copy.loan ? <p className="circ-message circ-message--info">{tc("desk.onLoan", { reader: copy.loan.reader.full_name })}</p> : <span className={`circ-badge ${copy.status === "available" ? "is-good" : "is-bad"}`}>{tc(`copy.status.${copy.status}`)}</span>}
              <div className="circ-row">
                {copy.loan ? <Btn kind="primary" onClick={() => run(() => accept(copy.barcode))} disabled={busy}>{tc("desk.accept")}</Btn> : null}
                {copy.status === "available" ? <Btn kind="primary" onClick={issue} disabled={busy || !reader}>{tc(reader && !reader.card ? "desk.issueWithCard" : "desk.issue")}</Btn> : null}
                <Btn onClick={() => { setLabels([copy]); setPrinting("label"); }}>{tc("label.title")}</Btn>
                <Btn onClick={() => { setCopy(null); setMessage(null); bookInput.current?.focus(); }}>{tc("desk.clearBook")}</Btn>
              </div>
            </>
          ) : !copies ? <Empty>{tc("desk.noBook")}</Empty> : null}
          {!copy || copies ? <Btn onClick={() => { setMessage(null); openAdding("", isTitleQuery(bookText.trim()) ? bookText.trim() : "", null); }} disabled={busy}>{tc("desk.newCopy")}</Btn> : null}
        </section>
      </div>
      {printing === "label" && labels.length ? <LabelPrint copies={labels} onClose={() => setPrinting(null)} /> : null}
      {printing === "card" && reader?.card ? <PrintLayer onDone={() => setPrinting(null)}><LibraryCardDocument card={reader.card} /></PrintLayer> : null}
    </div>
  );
}
