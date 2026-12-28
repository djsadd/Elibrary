import { useCallback, useEffect, useState } from "react";
import { errorText } from "./api";

const STEP = 50;

/** List that grows with "show more"; `deps` restart it, `reload` refreshes what is already shown. */
export function usePaged<T>(load: (limit: number, offset: number) => Promise<{ total: number; items: T[] }>, deps: unknown[]) {
  const [limit, setLimit] = useState(STEP);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{ items: T[]; total: number; loading: boolean; error: string | null }>({ items: [], total: 0, loading: true, error: null });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    const pages = Array.from({ length: Math.ceil(limit / 200) }, (_, i) => load(Math.min(200, limit - i * 200), i * 200));
    Promise.all(pages)
      .then((parts) => { if (alive) setState({ items: parts.flatMap((p) => p.items), total: parts[0].total, loading: false, error: null }); })
      .catch((e) => { if (alive) setState((s) => ({ ...s, loading: false, error: errorText(e) })); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, limit, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload, more: () => setLimit((n) => n + STEP), hasMore: state.items.length < state.total };
}
