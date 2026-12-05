import { useAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useCallback, useMemo } from "react";

export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export type CaseMode = "pair" | "separate" | "upper" | "lower";
export type ModelStyle = "solid" | "darkdash" | "trace";
export type TraceStyle = "dashed" | "dotted" | "solid" | "outline";
export type PaperSize = "letter" | "a4";
export type FontSource = "patrick" | "annie" | "installed" | "file";

export interface SheetSettings {
  /** Selected capital letters, A–Z order, e.g. "ABC". */
  letters: string;
  caseMode: CaseMode;
  /** Extra rows, one word / name / number group per line. */
  extra: string;
  paper: PaperSize;
  /** Cap height in mm (baseline → top line). */
  size: number;
  /** Copies per row; 0 fills the row. */
  reps: number;
  blankRow: boolean;
  modelStyle: ModelStyle;
  traceStyle: TraceStyle;
  /** Tracing darkness, 0–100. */
  shade: number;
  fade: boolean;
  title: string;
  showName: boolean;
  showDate: boolean;
  footer: string;
  pageNums: boolean;
  fontSource: FontSource;
  /** Font family name when fontSource is "installed". */
  fontName: string;
}

export const DEFAULT_SETTINGS: SheetSettings = {
  letters: ALPHABET,
  caseMode: "pair",
  extra: "",
  paper: "letter",
  size: 13,
  reps: 0,
  blankRow: false,
  modelStyle: "solid",
  traceStyle: "dashed",
  shade: 55,
  fade: false,
  title: "Handwriting practice",
  showName: false,
  showDate: true,
  footer: "",
  pageNums: true,
  fontSource: "patrick",
  fontName: "",
};

const settingsAtom = atomWithStorage<Partial<SheetSettings>>(
  "letter-bingo:practice-sheet-settings",
  {},
);

/** Sheet settings, remembered in this browser. */
export function useSheetSettings() {
  const [stored, setStored] = useAtom(settingsAtom);
  // merge so settings saved by an older version still get defaults for new fields
  const settings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...stored }), [stored]);
  const update = useCallback(
    (patch: Partial<SheetSettings>) => setStored((prev) => ({ ...prev, ...patch })),
    [setStored],
  );
  const reset = useCallback(() => setStored({}), [setStored]);
  return { settings, update, reset };
}
