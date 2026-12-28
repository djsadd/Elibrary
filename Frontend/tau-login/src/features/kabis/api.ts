import { api, BASE } from "@/shared/api/client";
import { t } from "@/shared/i18n";
import { errorText } from "@/features/circulation/api";

export type KabisBook = {
  id: number; title: string; authors: string | null; year: string | null; published: string | null; pages: number | null;
  lang: "ru" | "kk" | "en" | null; kind: string | null; isbn: string | null; bbk: string | null; author_sign: string | null;
  subjects: string[]; keywords: string[]; description: string; copies: { place: string; count: number }[];
  files: { name: string; url: string | null }[];
};
export type KabisStatus = {
  enabled: boolean; state: "idle" | "running" | "done" | "failed"; done: number; total: number;
  error: string | null; finished_at: string | null; books: number; with_files: number;
};

const ROOT = "/api/catalog/kabis";
export const tk = (key: string, vars?: Record<string, string | number>) => t(`kabis.${key}`, vars);

export function kabisError(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  return code.startsWith("kabis_") ? tk(`errors.${code}`) : errorText(error);
}
/** usePaged shows the message of the error as it is. */
const readable = <T,>(request: Promise<T>) => request.catch((e) => { throw new Error(kabisError(e)); });

export const kabis = {
  status: () => api<KabisStatus>(`${ROOT}/status`),
  sync: () => api<KabisStatus>(`${ROOT}/sync`, { method: "POST" }),
  books: (p: { q: string; files: boolean; lang: string; limit: number; offset: number }) => {
    const query = new URLSearchParams({ limit: String(p.limit), offset: String(p.offset) });
    if (p.q) query.set("q", p.q);
    if (p.files) query.set("files", "true");
    if (p.lang) query.set("lang", p.lang);
    return readable(api<{ total: number; items: KabisBook[] }>(`${ROOT}/books?${query}`));
  },
};

/** Files can be hundreds of megabytes, so the browser opens them itself by a short-lived link. */
export async function openKabisFile(book: KabisBook, index: number): Promise<void> {
  const direct = book.files[index].url;
  if (direct) return void window.open(direct, "_blank", "noopener,noreferrer");
  const tab = window.open("", "_blank"); // opened before the request, otherwise the browser blocks it as a pop-up
  try {
    const { url } = await api<{ url: string }>(`${ROOT}/books/${book.id}/files/${index}/link`, { method: "POST" });
    if (tab) { tab.opener = null; tab.location.replace(BASE + url); } else window.location.assign(BASE + url);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
