import { useState } from "react";
import { ChartCard, KpiTile, RankedBars, SegmentedControl, TrendChart } from "@/components/charts/Charts";
import { CHART } from "@/components/charts/chartUtils";
import { circulation, dateText, downloadReport, errorText, tc } from "@/features/circulation/api";
import { fmtDay, foldDailyToWeeks, rangeForDays, ti, useAsync } from "@/pages/insights/shared";
import { Btn, DueBadge, Empty, Message } from "@/components/circulation/ui";

export default function StatsPage() {
  const [days, setDays] = useState(30);
  const [failed, setFailed] = useState<string | null>(null);
  const { from, to } = rangeForDays(days);
  const stats = useAsync(() => circulation.stats(from, to), [from, to]);
  const debtors = useAsync(() => circulation.loans({ state: "overdue", limit: 10 }), []);
  const data = stats.data;
  const none = tc("stats.noData");
  const folded = days > 120;

  return (
    <div className="circ-stats">
      <div className="circ-head"><h2>{tc("tabs.stats")}</h2>
        <div className="circ-row">
          <SegmentedControl value={days} onChange={setDays} label={ti("common.period")} options={[7, 30, 90, 365].map((n) => ({ value: n, label: tc("stats.days", { n }) }))} />
          <Btn onClick={() => { setFailed(null); downloadReport("loans", from, to).catch((e) => setFailed(errorText(e))); }}>{tc("stats.export")}</Btn>
        </div>
      </div>
      <Message message={failed || stats.error ? { tone: "error", text: failed ?? errorText(new Error(stats.error!)) } : null} />
      {!data ? (stats.loading ? <Empty>{tc("common.loading")}</Empty> : <Btn onClick={stats.reload}>{tc("common.retry")}</Btn>) : (
        <>
          <div className="circ-kpis">
            {(["issued", "returned"] as const).map((k) => <KpiTile key={k} label={tc(`stats.${k}`)} value={data.totals[k]} hint={tc("stats.period")} />)}
            {(["active", "overdue", "cards", "copies"] as const).map((k) => <KpiTile key={k} label={tc(`stats.${k}`)} value={data.totals[k]} hint={tc("stats.now")} accent={k === "overdue" && data.totals.overdue > 0} />)}
          </div>
          <ChartCard title={tc("stats.daily")} subtitle={folded ? ti("common.weeklyNote") : undefined}>
            <TrendChart data={foldDailyToWeeks(data.daily, ["issued", "returned"])} xKey="day" formatX={fmtDay} formatAxis={(n) => (Number.isInteger(n) ? String(n) : "")} emptyText={none}
              series={[{ key: "issued", label: tc("stats.issued"), color: CHART.s1 }, { key: "returned", label: tc("stats.returned"), color: CHART.s2 }]} />
          </ChartCard>
          <div className="circ-charts">
            <ChartCard title={tc("stats.topBooks")}><RankedBars emptyText={none} items={data.top_books.map((b) => ({ key: b.book_id, label: b.title, value: b.count, href: `/admin/books/${b.book_id}` }))} /></ChartCard>
            <ChartCard title={tc("stats.topReaders")}><RankedBars emptyText={none} items={data.top_readers.map((r) => ({ key: r.user_id, label: r.full_name, sub: r.group_name, value: r.count }))} /></ChartCard>
            <ChartCard title={tc("stats.faculties")}><RankedBars emptyText={none} items={data.by_faculty.map((f) => ({ key: f.key, label: f.key || tc("common.none"), value: f.count }))} /></ChartCard>
            <ChartCard title={tc("stats.groups")}><RankedBars emptyText={none} items={data.by_group.map((f) => ({ key: f.key, label: f.key || tc("common.none"), value: f.count }))} /></ChartCard>
          </div>
          <ChartCard title={`${tc("stats.debtors")}: ${data.totals.overdue}`}>
            {debtors.data?.items.length ? (
              <ul className="circ-loans">{debtors.data.items.map((loan) => (
                <li key={loan.id} className="circ-loan"><div className="circ-loan__main"><strong>{loan.reader.full_name}</strong><span>{[loan.reader.group_name, loan.book.title, dateText(loan.due_date)].filter(Boolean).join(" · ")}</span></div><DueBadge loan={loan} /></li>
              ))}</ul>
            ) : <Empty>{debtors.loading ? tc("common.loading") : debtors.error ? errorText(new Error(debtors.error)) : tc("stats.noDebtors")}</Empty>}
          </ChartCard>
        </>
      )}
    </div>
  );
}
