import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Empty, Message, Modal, type MessageData } from "@/components/circulation/ui";
import CopyForm from "@/components/circulation/CopyForm";
import LabelPrint from "@/components/circulation/LabelPrint";
import { tc, type BookOption, type Copy } from "@/features/circulation/api";
import { usePaged } from "@/features/circulation/usePaged";
import { kabis, kabisError, openKabisFile, tk, type KabisBook, type KabisStatus } from "@/features/kabis/api";
import { useLangVersion } from "@/pages/insights/shared";
import "@/styles/circulation.css";

const LANGS = ["ru", "kk", "en"] as const;
const asOption = (b: KabisBook): BookOption => ({ book_id: null, kabis_id: b.id, title: b.title, authors: b.authors ? [b.authors] : [], year: b.year, isbn: b.isbn, published: b.published, places: b.copies.map((c) => c.place), copies: 0 });
const copiesTotal = (book: KabisBook) => book.copies.reduce((sum, c) => sum + c.count, 0);

export default function KabisPage() {
  useLangVersion();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [files, setFiles] = useState(false);
  const [lang, setLang] = useState("");
  const [book, setBook] = useState<KabisBook | null>(null);
  const [adding, setAdding] = useState<KabisBook | null>(null);
  const [labels, setLabels] = useState<Copy[] | null>(null);
  const [status, setStatus] = useState<KabisStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = usePaged((limit, offset) => kabis.books({ q, files, lang, limit, offset }), [q, files, lang]);

  const { reload } = list;
  const wasRunning = useRef(false);
  const apply = useCallback((next: KabisStatus) => {
    setStatus(next);
    if (wasRunning.current && next.state !== "running") reload();
    wasRunning.current = next.state === "running";
  }, [reload]);
  useEffect(() => { kabis.status().then(apply, (e) => setError(kabisError(e))); }, [apply]);
  const running = status?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => { kabis.status().then(apply, () => undefined); }, 3000); // a missed poll is retried
    return () => window.clearInterval(timer);
  }, [running, apply]);

  const sync = async () => {
    setError(null);
    try { apply(await kabis.sync()); } catch (e) { setError(kabisError(e)); }
  };

  const problem = error ?? (status?.state === "failed" && status.error ? tk(`errors.${status.error}`) : status && !status.enabled ? tk("errors.kabis_off") : null);
  const progress: MessageData | null = running ? { tone: "info", text: status.total ? tk("progress", { done: status.done, total: status.total }) : tk("starting") } : problem ? { tone: "error", text: problem } : null;

  return (
    <div className="circ">
      <div className="circ-head"><h2>{tk("title")} <small>{list.total}</small></h2><Btn kind="primary" onClick={() => void sync()} disabled={!status?.enabled || running}>{tk(running ? "syncing" : "sync")}</Btn></div>
      <p className="circ-note">{tk("intro")} {status?.finished_at ? tk("last", { date: new Date(status.finished_at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }), books: status.books, files: status.with_files }) : null}</p>
      <Message message={progress} />
      <div className="circ-filters">
        <div className="circ-row">
          <div className="circ-switch" role="group">{[false, true].map((f) => <button key={String(f)} type="button" aria-pressed={files === f} onClick={() => setFiles(f)}>{tk(f ? "withFiles" : "all")}</button>)}</div>
          <select className="kabis-lang" aria-label={tk("lang")} value={lang} onChange={(e) => setLang(e.target.value)}><option value="">{tk("anyLang")}</option>{LANGS.map((l) => <option key={l} value={l}>{tk(`langs.${l}`)}</option>)}</select>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}><input type="search" aria-label={tk("search")} placeholder={tk("search")} value={text} maxLength={200} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQ(""); }} /><Btn type="submit">{tc("common.search")}</Btn></form>
      </div>
      <Message message={list.error ? { tone: "error", text: list.error } : null} />
      {list.items.length ? (
        <div className="circ-table"><table>
          <thead><tr><th>{tk("book")}</th><th>{tk("published")}</th><th>ISBN</th><th>{tk("copies")}</th><th>{tk("files")}</th></tr></thead>
          <tbody>{list.items.map((b) => (
            <tr key={b.id}>
              <td className="kabis-title"><button type="button" onClick={() => setBook(b)}>{b.title}</button><small>{b.authors}</small></td>
              <td>{b.published ?? b.year}</td><td className="tabular-nums">{b.isbn}</td><td>{copiesTotal(b) || ""}</td><td>{b.files.length || ""}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <Empty>{list.loading ? tc("common.loading") : status && !status.books ? tk("never") : tc("copy.emptySearch")}</Empty>}
      {list.hasMore ? <Btn onClick={list.more} disabled={list.loading}>{tc("common.more")}</Btn> : null}
      {book ? <BookDetails book={book} onClose={() => setBook(null)} onAdd={() => { setAdding(book); setBook(null); }} /> : null}
      {adding ? <CopyForm book={asOption(adding)} onCancel={() => setAdding(null)} onSaved={(saved) => { setAdding(null); setLabels(saved); }} /> : null}
      {labels ? <LabelPrint copies={labels} onClose={() => setLabels(null)} /> : null}
    </div>
  );
}

function BookDetails({ book, onClose, onAdd }: { book: KabisBook; onClose: () => void; onAdd: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = async (index: number) => {
    setBusy(true);
    setError(null);
    try { await openKabisFile(book, index); } catch (e) { setError(kabisError(e)); } finally { setBusy(false); }
  };
  const rows: [string, string | number | null][] = [
    [tk("description"), book.description], ["ISBN", book.isbn], [tk("lang"), book.lang && tk(`langs.${book.lang}`)],
    [tk("subjects"), book.subjects.join("; ")], [tk("keywords"), book.keywords.join(", ")],
    [tk("places"), book.copies.map((c) => `${c.place}: ${tk("count", { n: c.count })}`).join("; ")],
    [tk("bbk"), book.bbk], [tk("sign"), book.author_sign], [tk("id"), book.id],
  ];
  return (
    <Modal wide title={book.title} onClose={onClose}>
      <dl className="kabis-details">{rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {book.files.length ? (
        <ul className="circ-loans">{book.files.map((f, i) => (
          <li className="circ-loan" key={i}><div className="circ-loan__main">{f.name}</div><Btn kind="primary" onClick={() => void open(i)} disabled={busy}>{book.files.length > 1 ? tk("openN", { n: i + 1 }) : tk("open")}</Btn></li>
        ))}</ul>
      ) : null}
      <Message message={error ? { tone: "error", text: error } : null} />
      <div className="circ-row"><Btn onClick={onAdd}>{tc("desk.newCopy")}</Btn></div>
    </Modal>
  );
}
