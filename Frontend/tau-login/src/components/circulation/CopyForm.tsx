import { useEffect, useState, type FormEvent } from "react";
import { bookLine, circulation, errorText, tc, type BookOption, type Copy } from "@/features/circulation/api";
import { tk } from "@/features/kabis/api";
import { Btn, Field, Message, Modal } from "./ui";

/** KABIS often knows the only place where the book is kept. */
const placeOf = (book: BookOption | null) => (book?.places.length === 1 && book.places[0] !== "?" ? book.places[0] : "");

/** Modal form: link a barcode to a book from the catalogue or KABIS (or a new one). With no barcode the system creates it. */
export default function CopyForm({ code = "", title = "", isbn = "", manual = false, note, book: initialBook = null, onSaved, onCancel }: {
  code?: string; title?: string; isbn?: string; manual?: boolean; note?: string; book?: BookOption | null; onSaved: (copies: Copy[]) => void; onCancel: () => void;
}) {
  const [mode, setMode] = useState<"catalog" | "new">(manual ? "new" : "catalog");
  const [book, setBook] = useState<BookOption | null>(initialBook);
  const [search, setSearch] = useState(title || isbn);
  const [found, setFound] = useState<BookOption[] | null>(null);
  const [fields, setFields] = useState({ title, authors: "", year: "", isbn, barcode: code, inventory: "", location: placeOf(initialBook), count: "1" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bind = (key: keyof typeof fields) => ({ value: fields[key], onChange: (e: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: e.target.value })) });

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) return setFound(null);
    let stale = false;
    const timer = window.setTimeout(() => {
      circulation.findBooks(q).then((items) => { if (!stale) setFound(items); }, (e) => { if (!stale) setError(errorText(e)); });
    }, 300);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [search]);
  const pick = (next: BookOption | null) => {
    setFields((f) => (f.location === placeOf(book) ? { ...f, location: placeOf(next) } : f)); // a typed place stays
    setBook(next);
  };

  const single = Boolean(fields.barcode.trim() || fields.inventory.trim());
  const ready = mode === "new" ? fields.title.trim() : book;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await circulation.addCopies({
        ...(mode === "new"
          ? { new_book: { title: fields.title.trim(), authors: fields.authors.split(",").map((a) => a.trim()).filter(Boolean), year: fields.year.trim() || undefined, isbn: fields.isbn.trim() || undefined } }
          : book!.book_id ? { book_id: book!.book_id } : { kabis_id: book!.kabis_id! }),
        barcode: fields.barcode.trim() || undefined,
        inventory_number: fields.inventory.trim() || undefined,
        location: fields.location.trim() || undefined,
        count: single ? 1 : Math.max(1, Math.min(100, Number(fields.count) || 1)),
      }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal wide title={tc("copy.add")} onClose={onCancel}>
      <form className="circ-form" onSubmit={submit}>
        {note ? <Message message={{ tone: "info", text: note }} /> : null}
        <div className="circ-switch" role="group">
          {(["catalog", "new"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{tc(m === "new" ? "copy.newBook" : "copy.bookFromCatalog")}</button>)}
        </div>
        {mode === "new" ? (
          <div className="circ-grid">
            <Field label={tc("copy.bookTitle")} required maxLength={512} autoFocus {...bind("title")} />
            <Field label={tc("copy.authors")} maxLength={500} {...bind("authors")} />
            <Field label={tc("copy.year")} maxLength={10} inputMode="numeric" {...bind("year")} />
            <Field label={tc("copy.isbn")} maxLength={32} {...bind("isbn")} />
          </div>
        ) : book ? (
          <div>
            <div className="circ-picked"><strong>{book.title}</strong><Btn onClick={() => pick(null)}>{tc("desk.clearBook")}</Btn></div>
            <dl className="kabis-details">{([[tc("copy.author"), book.authors.join(", ")], [tk("published"), book.published ?? book.year], ["ISBN", book.isbn], [tk("places"), book.places.join(", ")]] as const)
              .filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          </div>
        ) : (
          <div>
            <Field label={tc("copy.findBook")} type="search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            {found ? (found.length ? (
              <ul className="circ-results">{found.map((b) => (
                <li key={`${b.book_id}:${b.kabis_id}`}><button type="button" onClick={() => pick(b)}><strong>{b.title}</strong><span>{bookLine(b)}</span></button></li>
              ))}</ul>
            ) : <p className="circ-empty">{tc("copy.noBooks")}</p>) : null}
          </div>
        )}
        <div className="circ-grid">
          <Field label={tc("copy.barcode")} placeholder={tc("copy.barcodeAuto")} maxLength={64} {...bind("barcode")} />
          <Field label={tc("copy.inventory")} maxLength={64} {...bind("inventory")} />
          <Field label={tc("copy.location")} maxLength={255} {...bind("location")} />
          {single ? null : <Field label={tc("copy.count")} type="number" min={1} max={100} {...bind("count")} />}
        </div>
        <Message message={error ? { tone: "error", text: error } : null} />
        <div className="circ-row"><Btn type="submit" kind="primary" disabled={!ready || busy}>{tc(fields.barcode.trim() ? "copy.create" : "copy.createPrint")}</Btn><Btn onClick={onCancel}>{tc("common.cancel")}</Btn></div>
      </form>
    </Modal>
  );
}
