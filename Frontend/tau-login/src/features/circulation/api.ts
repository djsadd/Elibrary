import { api, BASE } from "@/shared/api/client";
import { getLang, t } from "@/shared/i18n";

export type CardInfo = {
  number: string; status: "active" | "blocked"; block_reason: string | null; full_name: string;
  role: string | null; faculty: string | null; group_name: string | null; issued_at: string;
};
export type BookInfo = { id: number; title: string; year: string | null; isbn: string | null; authors: string[] };
/** A book a copy can be made for: from the catalogue (book_id), from KABIS (kabis_id) or both. */
export type BookOption = Omit<BookInfo, "id"> & {
  book_id: number | null; kabis_id: number | null; published: string | null; places: string[]; copies: number;
};
export type Loan = {
  id: number; book: BookInfo; copy: { id: number; barcode: string; inventory_number: string | null };
  reader: { user_id: number; full_name: string; group_name: string | null; card_number: string };
  issued_at: string; due_date: string; returned_at: string | null; outcome: "returned" | "lost" | null;
  renewals: number; renewals_left: number; days_overdue: number;
};
export type CopyStatus = "available" | "on_loan" | "lost" | "written_off";
export type Copy = {
  id: number; barcode: string; inventory_number: string | null; location: string | null;
  status: CopyStatus; book: BookInfo; loan: Loan | null;
};
export type Reader = {
  user_id: number; full_name: string; role: string | null; faculty: string | null; group_name: string | null;
  iin_tail: string | null; is_active: boolean; card: CardInfo | null;
};
export type ReaderDetails = Reader & { active: Loan[]; history: Loan[] };
export type Rules = { loan_days: number; max_loans: number; max_renewals: number; remind_days: number; block_on_overdue: boolean };
export type MyLibrary = { card: CardInfo | null; rules: Rules; active: Loan[]; history: Loan[] };
export type Scan =
  | { type: "card"; code: string; reader: { user_id: number; full_name: string } }
  | { type: "copy"; code: string; copy: Copy }
  | { type: "isbn"; code: string; book: BookInfo | null; options: BookOption[] }
  | { type: "unknown"; code: string };
export type LoanState = "active" | "overdue" | "closed" | "all";
export type Notice = {
  id: number; kind: "issued" | "renewed" | "returned" | "lost" | "due_soon" | "due_today" | "overdue";
  book_title: string; due_date: string; created_at: string; read: boolean;
};
export type Stats = {
  totals: Record<"issued" | "returned" | "active" | "overdue" | "lost" | "cards" | "copies", number>;
  daily: { day: string; issued: number; returned: number }[];
  top_books: { book_id: number; title: string; count: number }[];
  top_readers: { user_id: number; full_name: string; group_name: string | null; count: number }[];
  by_faculty: { key: string; count: number }[];
  by_group: { key: string; count: number }[];
};
export type NewCopies = {
  book_id?: number; kabis_id?: number; new_book?: { title: string; authors: string[]; year?: string; isbn?: string };
  barcode?: string; inventory_number?: string; location?: string; count?: number;
};
type Page<T> = { total: number; items: T[] };

const ROOT = "/api/catalog/circulation";
const send = <T,>(path: string, method = "POST", body?: unknown) =>
  api<T>(ROOT + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const query = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  return q.toString();
};

export const circulation = {
  me: () => api<MyLibrary>(`${ROOT}/me`),
  formMyCard: () => send<{ card: CardInfo }>("/me/card"),
  renewMine: (id: number) => send<Loan>(`/me/loans/${id}/renew`),
  notices: () => api<Notice[]>(`${ROOT}/me/notices`),
  readNotices: (ids?: number[]) => send("/me/notices/read", "POST", { ids }),
  clearNotices: () => send("/me/notices/clear"),
  availability: (bookId: number | string) => api<{ total: number; available: number }>(`${ROOT}/availability/${bookId}`),

  scan: (code: string) => api<Scan>(`${ROOT}/scan?${query({ code })}`),
  findReaders: (q: string) => api<Reader[]>(`${ROOT}/readers?${query({ q })}`),
  reader: (id: number) => api<ReaderDetails>(`${ROOT}/readers/${id}`),
  formCard: (id: number) => send<{ card: CardInfo }>(`/readers/${id}/card`),
  setCardStatus: (id: number, status: "active" | "blocked", block_reason?: string) =>
    send<{ card: CardInfo }>(`/readers/${id}/card`, "PATCH", { status, block_reason }),
  loans: (p: { state: LoanState; q?: string; limit?: number; offset?: number }) => api<Page<Loan>>(`${ROOT}/loans?${query(p)}`),
  issue: (user_id: number, barcode: string) => send<Loan>("/loans", "POST", { user_id, barcode }),
  giveBack: (barcode: string) => send<Loan>("/returns", "POST", { barcode }),
  renew: (id: number) => send<Loan>(`/loans/${id}/renew`),
  lost: (id: number) => send<Loan>(`/loans/${id}/lost`),
  copies: (p: { q?: string; status?: string; limit?: number; offset?: number }) => api<Page<Copy>>(`${ROOT}/copies?${query(p)}`),
  findBooks: (q: string) => api<BookOption[]>(`${ROOT}/books?${query({ q })}`),
  addCopies: (body: NewCopies) => send<Copy[]>("/copies", "POST", body),
  updateCopy: (id: number, body: Partial<Pick<Copy, "status" | "inventory_number" | "location">>) => send<Copy>(`/copies/${id}`, "PATCH", body),
  stats: (from: string, to: string) => api<Stats>(`${ROOT}/stats?${query({ from, to })}`),
  rules: () => api<Rules>(`${ROOT}/rules`),
  saveRules: (rules: Rules) => send<Rules>("/rules", "PUT", rules),
};

/** Excel files need the bearer token, so they are fetched and then saved from memory. */
export async function downloadReport(kind: "debtors" | "loans", from?: string, to?: string): Promise<void> {
  const token = localStorage.getItem("token") || sessionStorage.getItem("token");
  const res = await fetch(`${BASE}${ROOT}/export?${query({ kind, from, to, lang: getLang() })}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error("try_again");
  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: `${kind}-${from ? `${from}_${to}` : new Date().toISOString().slice(0, 10)}.xlsx` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const tc = (key: string, vars?: Record<string, string | number>) => {
  // Titles may contain "$&", which String.replace would treat as a pattern.
  const safe = vars && Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v).replace(/\$/g, "$$$$")]));
  return t(`circ.${key}`, safe);
};

/** The API answers with a rule code; unknown messages are shown as they are. */
export function errorText(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  const text = /^[a-z_]+$/.test(code) ? tc(`errors.${code}`) : code;
  return text.startsWith("circ.") ? code : text;
}

/** "2026-12-28" or an ISO timestamp -> "28.12.2026" */
export function dateText(value: string): string {
  const day = value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  return Number.isNaN(day.getTime()) ? value : day.toLocaleDateString("ru-RU");
}

/** Whole days from today to a calendar date; negative when it has passed. */
export function daysLeft(due: string): number {
  const now = new Date();
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}

export const roleText = (role: string | null) => {
  const text = role ? tc(`roles.${role.toLowerCase()}`) : "";
  return text.startsWith("circ.") ? role ?? "" : text;
};

export function noticeText(n: Notice): { title: string; body: string } {
  const vars = { book: n.book_title, date: dateText(n.due_date) };
  return { title: tc(`notice.${n.kind}.0`), body: tc(`notice.${n.kind}.1`, vars) };
}

/** One line under the title in a list of books to make a copy for. */
export const bookLine = (b: BookOption) =>
  [b.authors.join(", "), b.published ?? b.year, b.isbn && `ISBN ${b.isbn}`, b.book_id ? null : t("kabis.nav")].filter(Boolean).join(" · ");

export const cardNumberText = (n: string) => `TAU ${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
