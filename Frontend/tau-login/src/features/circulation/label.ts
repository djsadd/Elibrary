import { code128 } from "./code128";

export type LabelSize = { width: number; height: number };
export type LabelSettings = LabelSize & { paper: "roll" | "a4" };

export const LABEL_SIZES: LabelSize[] = [{ width: 58, height: 40 }, { width: 58, height: 30 }, { width: 40, height: 30 }, { width: 43, height: 25 }];
export const A4_LABEL: LabelSize = { width: 60, height: 30 };
const LIMITS = { width: [25, 110], height: [15, 150] } as const;
const KEY = "circ_label";

export const validSize = (s: LabelSize) => (["width", "height"] as const).every((k) => Number.isFinite(s[k]) && s[k] >= LIMITS[k][0] && s[k] <= LIMITS[k][1]);

/** The roll in the printer rarely changes, so the last choice is remembered on this computer. */
export function loadLabelSettings(): LabelSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && validSize(saved)) return { width: saved.width, height: saved.height, paper: saved.paper === "a4" ? "a4" : "roll" };
  } catch { /* unreadable settings: use the default */ }
  return { ...LABEL_SIZES[0], paper: "roll" };
}
export function saveLabelSettings(s: LabelSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: not remembered */ }
}

const DOT = 25.4 / 203; // common label printers have 203 dots per inch
/** Barcode place in mm: bars are whole printer dots and start on a dot, or thin bars blur. Under 2 dots a bar does not scan reliably. */
export function labelBarcode(value: string, labelWidth: number): { left: number; width: number; readable: boolean } {
  const modules = (code128(value) ?? []).reduce((a, b) => a + b, 20);
  const room = labelWidth - 2;
  const dots = Math.min(4, Math.floor(room / modules / DOT));
  if (dots < 2) return { left: 1, width: room, readable: false };
  const width = modules * dots * DOT;
  return { left: Math.round((labelWidth - width) / 2 / DOT) * DOT, width, readable: true };
}
