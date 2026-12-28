import { useEffect, useRef, useState } from "react";
import { tc, type Copy } from "@/features/circulation/api";
import { A4_LABEL, LABEL_SIZES, labelBarcode, loadLabelSettings, saveLabelSettings, validSize } from "@/features/circulation/label";
import BookLabel from "./BookLabel";
import PrintLayer from "./PrintLayer";
import { Btn, Field, Message } from "./ui";

const sizeKey = (s: { width: number; height: number }) => `${s.width}x${s.height}`;

/** Choose the label size, see the label, print: a roll gets one label per page, A4 gets a sheet to cut. */
export default function LabelPrint({ copies, onClose }: { copies: Copy[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState(loadLabelSettings);
  const [custom, setCustom] = useState(() => !LABEL_SIZES.some((s) => sizeKey(s) === sizeKey(settings)));
  const [printing, setPrinting] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const a4 = settings.paper === "a4";
  const size = a4 ? A4_LABEL : settings;
  const valid = validSize(size);
  const readable = valid && copies.every((c) => labelBarcode(c.barcode, size.width).readable);
  const choose = (value: string) => {
    setCustom(value === "custom");
    const preset = LABEL_SIZES.find((s) => sizeKey(s) === value);
    setSettings((s) => ({ ...s, ...preset, paper: value === "a4" ? "a4" : "roll" }));
  };
  const side = (key: "width" | "height") => ({
    type: "number", step: 1, value: settings[key] || "", onChange: (e: { target: { value: string } }) => setSettings((s) => ({ ...s, [key]: Number(e.target.value) })),
  });

  return (
    <dialog ref={dialog} className="circ circ-dialog" aria-labelledby="label-print-title" onClose={onClose}>
      <h2 id="label-print-title">{tc("label.title")} <small>{copies.length}</small></h2>
      <label className="circ-field"><span>{tc("label.size")}</span>
        <select value={a4 ? "a4" : custom ? "custom" : sizeKey(settings)} onChange={(e) => choose(e.target.value)}>
          {LABEL_SIZES.map((s) => <option key={sizeKey(s)} value={sizeKey(s)}>{tc("label.mm", { w: s.width, h: s.height })}</option>)}
          <option value="custom">{tc("label.custom")}</option>
          <option value="a4">{tc("label.a4")}</option>
        </select>
      </label>
      {custom && !a4 ? <div className="circ-grid circ-dialog__sides"><Field label={tc("label.width")} min={25} max={110} {...side("width")} /><Field label={tc("label.height")} min={15} max={150} {...side("height")} /></div> : null}
      {valid ? <div className="circ-dialog__preview"><BookLabel copy={copies[0]} size={size} /></div> : null}
      <Message message={!valid ? { tone: "error", text: tc("label.badSize") } : !readable ? { tone: "error", text: tc("label.tooNarrow") } : null} />
      <p className="circ-note">{tc(a4 ? "label.hintA4" : "label.hintRoll")}</p>
      <div className="circ-row">
        <Btn kind="primary" disabled={!valid || printing} onClick={() => { saveLabelSettings(settings); setPrinting(true); }}>{tc("common.print")}</Btn>
        <Btn onClick={() => dialog.current?.close()}>{tc("common.close")}</Btn>
      </div>
      {printing ? (
        <PrintLayer onDone={() => setPrinting(false)}>
          <style>{a4 ? "@page{size:A4;margin:10mm}" : `@page{size:${size.width}mm ${size.height}mm;margin:0}`}</style>
          <div className={a4 ? "label-sheet" : "label-roll"}>{copies.map((copy) => <BookLabel key={copy.id} copy={copy} size={size} />)}</div>
        </PrintLayer>
      ) : null}
    </dialog>
  );
}
