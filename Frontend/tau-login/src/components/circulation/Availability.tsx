import { useEffect, useState } from "react";
import { circulation, tc } from "@/features/circulation/api";

/** "In the library: 2 of 3" for books with registered copies; nothing otherwise. */
export default function Availability({ bookId }: { bookId: number | string }) {
  const [data, setData] = useState<{ total: number; available: number } | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    circulation.availability(bookId).then((d) => { if (alive) setData(d); }).catch(() => undefined);
    return () => { alive = false; };
  }, [bookId]);
  if (!data?.total) return null;
  return <div className="bd-badge"><i aria-hidden="true" />{data.available ? tc("availability", { a: data.available, t: data.total }) : tc("availabilityNone", { t: data.total })}</div>;
}
