import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/shared/api/client";
import { circulation, errorText, tc, type BookInfo, type Copy } from "@/features/circulation/api";
import { Btn, Field, Message, Modal } from "./ui";

type FoundBook = { id: number; title: string; year?: string | null; authors?: { name: string }[] };

/** Modal form: link a barcode to a catalogue book (or a new one). With no barcode the system creates it. */
export default function CopyForm({ code = "", title = "", note, book: initialBook = null, onSaved, onCancel }: {
  code?: string; title?: string; note?: string; book?: BookInfo | null; onSaved: (copies: Copy[]) => void; onCancel: () => void;
}) {
  const [mode, setMode] = useState<"catalog" | "new">("catalog");
  const [book, setBook] = useState<{ id: number; title: string } | null>(initialBook);
  const [search, setSearch] = useState(title);
  const [found, setFound] = useState<FoundBook[] | null>(null);
  const [fields, setFields] = useState({ title, authors: "", year: "", isbn: "", barcode: code, inventory: "", location: "", count: "1" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bind = (key: keyof typeof fields) => ({ value: fields[key], onChange: (e: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: e.target.value })) });

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) return setFound(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<{ items: FoundBook[] }>(`/api/catalog/books/search?q=${encodeURIComponent(q)}&limit=8`, { signal: controller.signal })
        .then((r) => setFound(r.items))
        .catch((e) => { if (!controller.signal.aborted) setError(errorText(e)); });
    }, 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [search]);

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
          : { book_id: book!.id }),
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
          <div className="circ-picked"><strong>{book.title}</strong><Btn onClick={() => setBook(null)}>{tc("common.cancel")}</Btn></div>
        ) : (
          <div>
            <Field label={tc("copy.findBook")} type="search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            {found ? (found.length ? (
              <ul className="circ-results">{found.map((b) => (
                <li key={b.id}><button type="button" onClick={() => setBook(b)}><strong>{b.title}</strong><span>{[b.authors?.map((a) => a.name).join(", "), b.year].filter(Boolean).join(" · ")}</span></button></li>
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
        <div className="circ-row"><Btn type="submit" kind="primary" disabled={!ready || busy}>{tc("copy.create")}</Btn><Btn onClick={onCancel}>{tc("common.cancel")}</Btn></div>
      </form>
    </Modal>
  );
}
