import type { ButtonHTMLAttributes, FormEvent, InputHTMLAttributes, ReactNode, RefObject } from "react";
import { daysLeft, tc, type Loan } from "@/features/circulation/api";

export function Btn({ kind = "plain", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "plain" | "danger" }) {
  return <button type="button" {...props} className={`circ-btn circ-btn--${kind} ${className}`} />;
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return <label className="circ-field"><span>{label}</span><input {...props} />{hint ? <small>{hint}</small> : null}</label>;
}

/** A field for a barcode scanner or for typing; Enter (which scanners send) submits it. */
export function ScanField({ id, label, placeholder, value, onChange, onSubmit, busy, inputRef }: {
  id: string; label: string; placeholder: string; value: string; onChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void; busy: boolean; inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <form className="circ-find" onSubmit={onSubmit}>
      <label htmlFor={id}>{label}</label>
      <div><input id={id} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} maxLength={100} /><Btn type="submit" kind="primary" disabled={busy}>{tc("common.search")}</Btn></div>
    </form>
  );
}

export type MessageData = { tone: "ok" | "error" | "info"; text: string };
export function Message({ message }: { message: MessageData | null }) {
  return <div aria-live="polite">{message ? <p className={`circ-message circ-message--${message.tone}`}>{message.text}</p> : null}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="circ-empty">{children}</p>;
}

export function DueBadge({ loan }: { loan: Loan }) {
  if (loan.returned_at) return <span className={`circ-badge ${loan.outcome === "lost" ? "is-bad" : ""}`}>{tc(`loan.${loan.outcome ?? "returned"}`)}</span>;
  if (loan.days_overdue > 0) return <span className="circ-badge is-bad">{tc("loan.overdue", { n: loan.days_overdue })}</span>;
  const left = Math.max(0, daysLeft(loan.due_date));
  return <span className={`circ-badge ${left <= 3 ? "is-soon" : "is-good"}`}>{left ? tc("loan.left", { n: left }) : tc("loan.today")}</span>;
}
