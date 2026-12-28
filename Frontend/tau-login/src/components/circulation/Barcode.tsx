import { code128 } from "@/features/circulation/code128";

/** Scannable Code 128 with the quiet zones scanners need. Always black on white. */
export default function Barcode({ value, className = "" }: { value: string; className?: string }) {
  const widths = code128(value);
  if (!widths) return null;
  let x = 10;
  const bars = widths.map((w, i) => {
    const bar = i % 2 ? "" : `M${x} 0h${w}v40h-${w}z`;
    x += w;
    return bar;
  });
  return (
    <svg className={className} viewBox={`0 0 ${x + 10} 40`} preserveAspectRatio="none" role="img" aria-label={value} shapeRendering="crispEdges">
      <rect width={x + 10} height="40" fill="#fff" />
      <path d={bars.join("")} fill="#000" />
    </svg>
  );
}
