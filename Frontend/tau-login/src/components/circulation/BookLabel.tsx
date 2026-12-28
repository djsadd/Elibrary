import type { CSSProperties } from "react";
import type { Copy } from "@/features/circulation/api";
import { labelBarcode, type LabelSize } from "@/features/circulation/label";
import Barcode from "./Barcode";

/** One sticker for a book copy. Sizes are real millimetres; black only, because label printers have one colour. */
export default function BookLabel({ copy, size }: { copy: Copy; size: LabelSize }) {
  const barcode = labelBarcode(copy.barcode, size.width);
  return (
    <div className="label" style={{ width: `${size.width}mm`, height: `${size.height}mm`, "--u": `${Math.min(size.width / 58, size.height / 40)}mm` } as CSSProperties}>
      <div className="label__org">Turan-Astana University</div>
      <div className="label__title">{copy.book.title}</div>
      <div className="label__barcode" style={{ width: `${barcode.width}mm`, marginLeft: `${barcode.left}mm` }}><Barcode value={copy.barcode} /></div>
      <div className="label__code">{copy.barcode}{copy.inventory_number ? ` · ${copy.inventory_number}` : ""}</div>
    </div>
  );
}
