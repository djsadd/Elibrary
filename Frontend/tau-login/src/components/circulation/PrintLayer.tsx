import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Mount to print only the children (see .print-layer in circulation.css); onDone fires when the dialog closes. */
export default function PrintLayer({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  useEffect(() => {
    let cancelled = false;
    const images = [...document.querySelectorAll<HTMLImageElement>(".print-layer img")];
    window.addEventListener("afterprint", onDone);
    Promise.all([document.fonts.ready, ...images.map((img) => img.decode().catch(() => undefined))]).then(() => {
      if (!cancelled) window.print();
    });
    return () => {
      cancelled = true;
      window.removeEventListener("afterprint", onDone);
    };
    // Printing happens once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(<div className="print-layer">{children}</div>, document.body);
}
