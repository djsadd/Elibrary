import { useEffect, useState } from "react";
import { circulation, errorText, tc, type Rules } from "@/features/circulation/api";
import { Btn, Empty, Field, Message, type MessageData } from "@/components/circulation/ui";

const LIMITS = { loan_days: [1, 365], max_loans: [1, 100], max_renewals: [0, 20], remind_days: [1, 30] } as const;

export default function RulesPage() {
  const [rules, setRules] = useState<Rules | null>(null);
  const [message, setMessage] = useState<MessageData | null>(null);
  useEffect(() => { circulation.rules().then(setRules).catch((e) => setMessage({ tone: "error", text: errorText(e) })); }, []);
  if (!rules) return <><Message message={message} />{message ? null : <Empty>{tc("common.loading")}</Empty>}</>;
  return (
    <form className="circ-form circ-rules" onSubmit={async (e) => {
      e.preventDefault();
      setMessage(null);
      try { setRules(await circulation.saveRules(rules)); setMessage({ tone: "ok", text: tc("common.saved") }); } catch (err) { setMessage({ tone: "error", text: errorText(err) }); }
    }}>
      <h2>{tc("rules.title")}</h2>
      {(Object.keys(LIMITS) as (keyof typeof LIMITS)[]).map((key) => (
        <Field key={key} type="number" required label={tc(`rules.${key}`)} min={LIMITS[key][0]} max={LIMITS[key][1]} value={Number.isNaN(rules[key]) ? "" : rules[key]} onChange={(e) => setRules({ ...rules, [key]: e.target.valueAsNumber })} />
      ))}
      <label className="circ-check"><input type="checkbox" checked={rules.block_on_overdue} onChange={(e) => setRules({ ...rules, block_on_overdue: e.target.checked })} />{tc("rules.block_on_overdue")}</label>
      <p className="circ-note">{tc("rules.note")}</p>
      <Message message={message} />
      <div><Btn type="submit" kind="primary">{tc("common.save")}</Btn></div>
    </form>
  );
}
