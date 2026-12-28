// src/shared/api/client.ts
export const BASE: string = resolveApiBase(import.meta.env.VITE_API_URL as string | undefined);

function resolveApiBase(raw?: string): string {
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw);
    if (isDockerInternalHost(url.hostname)) return "";
  } catch {
    return "";
  }
  return raw.replace(/\/$/, "");
}

function isDockerInternalHost(hostname: string): boolean {
  if (hostname === "localhost") return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return false;
  return !hostname.includes(".");
}

// Track a single refresh in-flight to de-duplicate concurrent 401s
let refreshPromise: Promise<string | null> | null = null;

function parseJwtExp(token: string | null): number | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (payload && typeof payload.exp === "number") return payload.exp;
  } catch {}
  return null;
}

function getActiveStorage(): Storage {
  // prefer where the token currently lives to preserve persistence semantics
  if (typeof localStorage !== "undefined" && localStorage.getItem("token")) return localStorage;
  return sessionStorage;
}

function saveTokens(accessToken: string | null, refreshToken?: string | null) {
  const store = getActiveStorage();
  if (accessToken) {
    store.setItem("token", accessToken);
    const exp = parseJwtExp(accessToken);
    if (exp) store.setItem("token_exp", String(exp)); else store.removeItem("token_exp");
  }
  if (refreshToken) {
    try { store.setItem("refresh_token", refreshToken); } catch {}
  }
}

async function tryRefresh(): Promise<string | null> {
  const store = getActiveStorage();
  const rt = store.getItem("refresh_token");
  if (!rt) return null;
  try {
    const r = await fetch(`${BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Backend expects { token: <refresh_token> }
      body: JSON.stringify({ token: rt }),
    });
    if (!r.ok) {
      const txt = await r.text().catch(() => `HTTP ${r.status}`);
      console.warn("refresh token failed", txt);
      return null;
    }
    const data = await r.json().catch(() => ({}));
    const token = extractAccessToken(data);
    const newRt = extractRefreshToken(data) || rt;
    if (token) {
      saveTokens(token, newRt);
      return token;
    }
  } catch (e) {
    console.warn("refresh token exception", e);
  }
  return null;
}

function extractAccessToken(obj: any): string | null {
  if (!obj) return null;
  if (typeof obj === "string") return obj;
  if (obj.access_token) return obj.access_token;
  if (obj.token) return obj.token;
  if (obj.jwt) return obj.jwt;
  if (obj.data) return extractAccessToken(obj.data);
  if (obj.result) return extractAccessToken(obj.result);
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === "string" && /token|jwt|access/i.test(k)) return v;
  }
  return null;
}

function extractRefreshToken(obj: any): string | null {
  if (!obj) return null;
  if (obj.refresh_token) return obj.refresh_token;
  if (obj.data) return extractRefreshToken(obj.data);
  for (const k of Object.keys(obj)) {
    const v = (obj as any)[k];
    if (typeof v === "string" && /refresh/i.test(k)) return v;
  }
  return null;
}

function uiLangHeader(): string | null {
  try {
    const raw = (localStorage.getItem("ui_lang") || "").toLowerCase();
    if (raw.startsWith("ru")) return "ru";
    if (raw.startsWith("kk") || raw.startsWith("kz")) return "kk";
    if (raw.startsWith("en")) return "en";
  } catch {}
  try {
    const nav = (navigator?.language || "").toLowerCase();
    if (nav.startsWith("ru")) return "ru";
    if (nav.startsWith("kk") || nav.startsWith("kz")) return "kk";
    if (nav.startsWith("en")) return "en";
  } catch {}
  return null;
}

function readResponse<T>(response: Response): Promise<T> {
  // Successful DELETE endpoints have no JSON body.
  if (response.status === 204 || response.status === 205) return Promise.resolve(undefined as T);
  return response.json();
}

export class ApiError extends Error {
  status:number;
  retryAfter:number|null;
  constructor(message:string,status:number,retryAfter:number|null=null){super(message);this.name='ApiError';this.status=status;this.retryAfter=retryAfter;}
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("token") || sessionStorage.getItem("token");
  const isAuthEndpoint = /^\/?api\/auth\/(login|register|refresh|verify|platonus|2fa|password-reset)/i.test(path);
  if (!token && !isAuthEndpoint) {
    // Immediately redirect unauthenticated users to login for protected calls
    try { window.dispatchEvent(new CustomEvent("auth:logout")); } catch {}
    try { if (typeof window !== "undefined") window.location.assign("/login"); } catch {}
    throw new Error("No bearer token");
  }
  const doFetch = async (auth?: string) => {
    const lang = uiLangHeader();
    const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
    const mergedHeaders = {
      // для FormData браузер сам выставит multipart/form-data с boundary
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers || {} as any),
      ...(auth ? { Authorization: `Bearer ${auth}` } : (token ? { Authorization: `Bearer ${token}` } : {})),
      ...(lang ? { "Accept-Language": lang, "X-UI-Lang": lang } : {}),
    } as any;
    return fetch(`${BASE}${path}`, {
      cache: init.cache ?? "no-store",
      ...init,
      headers: mergedHeaders,
    });
  };
  let res = await doFetch();
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    let message = txt || `HTTP ${res.status}`;
    try {
      const j = JSON.parse(txt);
      if (Array.isArray(j?.detail)) {
        const first = j.detail[0];
        const loc = Array.isArray(first?.loc) ? first.loc.join('.') : '';
        const msg = first?.msg || first?.message || first?.error || JSON.stringify(first);
        message = `${res.status} ${res.statusText || ''}`.trim() + (msg ? `: ${msg}` : '') + (loc ? ` (${loc})` : '');
      } else {
        message = j?.detail || j?.message || j?.error || message;
      }
    } catch {}
    // if unauthorized, clear stored token (server-side expired/invalidated) and notify app
    if (res.status === 401) {
      // attempt token refresh once
      if (!refreshPromise) refreshPromise = tryRefresh();
      const newToken = await refreshPromise.finally(() => { refreshPromise = null; });
      if (newToken) {
        res = await doFetch(newToken);
        if (res.ok) return readResponse<T>(res);
      }
      // no refresh or failed: clear and logout
      try {
        localStorage.removeItem("token"); localStorage.removeItem("token_exp"); localStorage.removeItem("refresh_token");
        sessionStorage.removeItem("token"); sessionStorage.removeItem("token_exp"); sessionStorage.removeItem("refresh_token");
      } catch {}
      try { window.dispatchEvent(new CustomEvent("auth:logout")); } catch {}
    }
    const retry=Number(res.headers.get('Retry-After'));
    throw new ApiError(message,res.status,Number.isFinite(retry)&&retry>0?retry:null);
  }
  return readResponse<T>(res);
}
