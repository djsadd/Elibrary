import { useEffect, useSyncExternalStore } from "react";
import { circulation, type Notice } from "./api";

// One list shared by the desktop and mobile bells, so the server is polled once.
let notices: Notice[] = [];
let owner: string | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();
const token = () => localStorage.getItem("token") || sessionStorage.getItem("token");

function set(next: Notice[]) {
  notices = next;
  listeners.forEach((notify) => notify());
}

function load() {
  if (document.hidden || !token()) return;
  circulation.notices().then(set).catch(() => undefined);
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) timer = window.setInterval(load, 120_000);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.clearInterval(timer);
  };
}

let lastLoad = 0;
export function useLoanNotices() {
  const items = useSyncExternalStore(subscribe, () => notices);
  useEffect(() => {
    // Another account signed in: never show the previous reader's loans.
    const user = token()?.split(".")[1] ?? null;
    if (user !== owner) {
      owner = user;
      lastLoad = 0;
      set([]);
    }
    if (Date.now() - lastLoad < 2_000) return;
    lastLoad = Date.now();
    load();
  }, []);
  return {
    items,
    unread: items.some((n) => !n.read),
    read: (ids?: number[]) => {
      set(notices.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
      circulation.readNotices(ids).catch(() => undefined);
    },
    clear: () => {
      set([]);
      circulation.clearNotices().catch(() => undefined);
    },
  };
}
