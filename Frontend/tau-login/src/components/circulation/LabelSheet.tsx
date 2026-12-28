import type { Copy } from "@/features/circulation/api";
import Barcode from "./Barcode";
import PrintLayer from "./PrintLayer";

/** Stickers for book copies, 3 per row on A4. */
export default function LabelSheet({ copies, onDone }: { copies: Copy[]; onDone: () => void }) {
  return (
    <PrintLayer onDone={onDone}>
      <div className="label-sheet">
        {copies.map((copy) => (
          <div className="label" key={copy.id}>
            <div className="label__title">{copy.book.title}</div>
            <Barcode value={copy.barcode} className="label__barcode" />
            <div className="label__code">{copy.barcode}{copy.inventory_number ? ` · ${copy.inventory_number}` : ""}</div>
          </div>
        ))}
      </div>
    </PrintLayer>
  );
}
