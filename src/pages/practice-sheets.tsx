import { useAtomValue } from "jotai";
import Head from "next/head";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { SheetPage } from "~/components/practice-sheet/sheet-page";
import { Button } from "~/components/ui/button";
import {
  BUILTIN_FONTS,
  loadBuiltinFont,
  loadFontFile,
  loadInstalledFont,
} from "~/lib/handwriting/fonts";
import { layoutSheet, PAPER } from "~/lib/handwriting/layout";
import {
  ALPHABET,
  useSheetSettings,
  type CaseMode,
  type FontSource,
  type ModelStyle,
  type PaperSize,
  type TraceStyle,
} from "~/lib/handwriting/settings";
import { lettersAtom } from "~/lib/state";
import { cn } from "~/lib/utils";

const inputClass =
  "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const sortLetters = (s: string) =>
  [...new Set(s.toUpperCase().replace(/[^A-Z]/g, ""))].sort().join("");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-border py-3">
      <legend className="pr-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {title}
      </legend>
      <div className="space-y-2">{children}</div>
    </fieldset>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-sm">
        {label}
      </label>
      {children}
    </div>
  );
}

function Check({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export default function PracticeSheets() {
  const { settings: s, update } = useSheetSettings();
  const bingoLetters = useAtomValue(lettersAtom);
  const [typed, setTyped] = useState("");
  const [fontFile, setFontFile] = useState<File | null>(null);
  const [family, setFamily] = useState<string | null>(null);
  // The font selection the current `family` was resolved for. While it differs from the
  // live selection (including the first render after a change), printing waits.
  const [resolvedFor, setResolvedFor] = useState<{
    source: FontSource;
    name: string;
    file: File | null;
  } | null>(null);
  const [fontFailed, setFontFailed] = useState(false);
  const fontPending =
    resolvedFor?.source !== s.fontSource ||
    resolvedFor.name !== s.fontName ||
    resolvedFor.file !== fontFile;
  const [fontStatus, setFontStatus] = useState({ message: "Loading font…", error: false });

  // Resolve the chosen font to a loaded CSS family. Falls back to Patrick Hand.
  useEffect(() => {
    let cancelled = false;
    const request = { source: s.fontSource, name: s.fontName, file: fontFile };
    const run = async () => {
      let fam: string | null = null;
      let message = "";
      let error = false;
      if (s.fontSource === "patrick" || s.fontSource === "annie") {
        const label = BUILTIN_FONTS[s.fontSource].label;
        try {
          fam = await loadBuiltinFont(s.fontSource);
          message = `Using ${label}.`;
        } catch {
          message = `Couldn’t load ${label}.`;
          error = true;
        }
      } else if (s.fontSource === "installed") {
        const name = s.fontName.trim();
        fam = name ? await loadInstalledFont(name) : null;
        message = !name
          ? "Type the name of a font installed on this computer."
          : fam
            ? `Using installed font “${name}”.`
            : `Couldn’t find “${name}” on this computer. Check the spelling, or load the font file instead.`;
        error = !fam;
      } else if (fontFile) {
        try {
          fam = await loadFontFile(fontFile);
          message = `Using “${fontFile.name}”. Choose the file again after reloading the page.`;
        } catch {
          message = `Couldn’t read “${fontFile.name}” as a font.`;
          error = true;
        }
      } else {
        message = "Choose a font file to load.";
        error = true;
      }
      if (!fam) {
        try {
          fam = await loadBuiltinFont("patrick");
          message += " Showing Patrick Hand for now.";
        } catch {
          message += " Patrick Hand couldn’t load either. Check your connection and reload the page.";
          error = true;
        }
      }
      if (!cancelled) {
        if (fam) setFamily(fam);
        setFontFailed(!fam);
        setFontStatus({ message, error });
        setResolvedFor(request);
      }
    };
    const timer = setTimeout(
      () =>
        void run().catch(() => {
          if (cancelled) return;
          setFontFailed(true);
          setFontStatus({ message: "The font failed to load. Reload the page to try again.", error: true });
          setResolvedFor(request);
        }),
      s.fontSource === "installed" ? 400 : 0, // wait for typing to pause
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [s.fontSource, s.fontName, fontFile]);

  const layout = useMemo(() => (family ? layoutSheet(s, family) : null), [s, family]);
  const paper = PAPER[s.paper] ?? PAPER.letter;

  const toggleLetter = (letter: string) => {
    setTyped("");
    update({
      letters: s.letters.includes(letter)
        ? s.letters.replace(letter, "")
        : sortLetters(s.letters + letter),
    });
  };

  const quick = (letters: string) => {
    setTyped("");
    update({ letters });
  };

  return (
    <>
      <Head>
        <title>Lettering Bingo - Practice Sheets</title>
        <meta name="description" content="Make printable handwriting practice sheets for tracing letters" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      {/* Print the pages at their true paper size, edge to edge */}
      <style>{`
        @page { size: ${paper.css}; margin: 0; }
        @media print { .sheet-page svg { width: ${paper.width}mm; height: ${paper.height}mm; } }
      `}</style>

      <div className="flex flex-col gap-6 px-4 pb-10 md:flex-row md:items-start print:block print:p-0">
        <aside className="w-full shrink-0 md:sticky md:top-4 md:max-h-[calc(100vh-2rem)] md:w-80 md:overflow-y-auto md:pr-2 print:hidden">
          <h2 className="text-2xl">Practice Sheets</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Pick letters, then print or save the sheet as a PDF.
          </p>

          <Section title="Letters">
            <div className="grid grid-cols-7 gap-1">
              {[...ALPHABET].map((letter) => {
                const on = s.letters.includes(letter);
                return (
                  <button
                    key={letter}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleLetter(letter)}
                    className={cn(
                      "rounded-md border py-1.5 text-sm font-bold",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-secondary text-muted-foreground",
                    )}
                  >
                    {letter}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => quick(ALPHABET)}>
                All
              </Button>
              <Button size="sm" variant="outline" onClick={() => quick("")}>
                None
              </Button>
              <Button size="sm" variant="outline" onClick={() => quick("AEIOU")}>
                Vowels
              </Button>
              <Button size="sm" variant="outline" onClick={() => quick(ALPHABET.replace(/[AEIOU]/g, ""))}>
                Consonants
              </Button>
            </div>
            <Field label="…or type the letters you want" htmlFor="typed">
              <input
                id="typed"
                type="text"
                className={inputClass}
                placeholder="e.g. satpin"
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  update({ letters: sortLetters(e.target.value) });
                }}
              />
            </Field>
            <Field label="Show" htmlFor="caseMode">
              <select
                id="caseMode"
                className={inputClass}
                value={s.caseMode}
                onChange={(e) => update({ caseMode: e.target.value as CaseMode })}
              >
                <option value="pair">Upper + lower together (Aa)</option>
                <option value="separate">Upper and lower on separate rows</option>
                <option value="upper">Uppercase only (A)</option>
                <option value="lower">Lowercase only (a)</option>
              </select>
            </Field>
            <Field label="Extra rows: words, names or numbers (one per line)" htmlFor="extra">
              <textarea
                id="extra"
                className={cn(inputClass, "min-h-16")}
                placeholder={"cat\nEmma\n1 2 3"}
                value={s.extra}
                onChange={(e) => update({ extra: e.target.value })}
              />
            </Field>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTyped("");
                update({ letters: "", extra: bingoLetters.join("\n") });
              }}
            >
              Use my Bingo letters
            </Button>
            <p className="text-xs text-muted-foreground">
              Replaces the selection with the letters from Settings, one row each.
            </p>
          </Section>

          <Section title="Layout">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Paper" htmlFor="paper">
                <select
                  id="paper"
                  className={inputClass}
                  value={s.paper}
                  onChange={(e) => update({ paper: e.target.value as PaperSize })}
                >
                  <option value="letter">US Letter</option>
                  <option value="a4">A4</option>
                </select>
              </Field>
              <Field label="Letter size" htmlFor="size">
                <select
                  id="size"
                  className={inputClass}
                  value={s.size}
                  onChange={(e) => update({ size: Number(e.target.value) })}
                >
                  <option value={10}>Small</option>
                  <option value={13}>Medium</option>
                  <option value={16}>Large</option>
                  <option value={20}>Extra large</option>
                </select>
              </Field>
            </div>
            <Field label="Copies per row" htmlFor="reps">
              <select
                id="reps"
                className={inputClass}
                value={s.reps}
                onChange={(e) => update({ reps: Number(e.target.value) })}
              >
                <option value={0}>Fill the row</option>
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Check
              id="blankRow"
              label="Add an empty row after each line"
              checked={s.blankRow}
              onChange={(blankRow) => update({ blankRow })}
            />
          </Section>

          <Section title="Letter style">
            <Field label="First copy in each row" htmlFor="modelStyle">
              <select
                id="modelStyle"
                className={inputClass}
                value={s.modelStyle}
                onChange={(e) => update({ modelStyle: e.target.value as ModelStyle })}
              >
                <option value="solid">Solid, dark (example)</option>
                <option value="darkdash">Dashed, dark</option>
                <option value="trace">Same as the rest</option>
              </select>
            </Field>
            <Field label="Tracing copies" htmlFor="traceStyle">
              <select
                id="traceStyle"
                className={inputClass}
                value={s.traceStyle}
                onChange={(e) => update({ traceStyle: e.target.value as TraceStyle })}
              >
                <option value="dashed">Dashed centre line</option>
                <option value="dotted">Dotted centre line</option>
                <option value="solid">Solid, light</option>
                <option value="outline">Dashed outline</option>
              </select>
            </Field>
            <Field label="Tracing darkness" htmlFor="shade">
              <input
                id="shade"
                type="range"
                min={20}
                max={85}
                className="w-full"
                value={s.shade}
                onChange={(e) => update({ shade: Number(e.target.value) })}
              />
            </Field>
            <Check id="fade" label="Fade copies across the row" checked={s.fade} onChange={(fade) => update({ fade })} />
          </Section>

          <Section title="Header & footer">
            <Field label="Title" htmlFor="title">
              <input
                id="title"
                type="text"
                className={inputClass}
                value={s.title}
                onChange={(e) => update({ title: e.target.value })}
              />
            </Field>
            <Check id="showName" label="Name line" checked={s.showName} onChange={(showName) => update({ showName })} />
            <Check id="showDate" label="Date line" checked={s.showDate} onChange={(showDate) => update({ showDate })} />
            <Field label="Footer text" htmlFor="footer">
              <input
                id="footer"
                type="text"
                className={inputClass}
                placeholder="optional"
                value={s.footer}
                onChange={(e) => update({ footer: e.target.value })}
              />
            </Field>
            <Check id="pageNums" label="Page numbers" checked={s.pageNums} onChange={(pageNums) => update({ pageNums })} />
          </Section>

          <Section title="Font">
            <Field label="Font" htmlFor="fontSource">
              <select
                id="fontSource"
                className={inputClass}
                value={s.fontSource}
                onChange={(e) => update({ fontSource: e.target.value as FontSource })}
              >
                <option value="patrick">{BUILTIN_FONTS.patrick.label}</option>
                <option value="annie">{BUILTIN_FONTS.annie.label}</option>
                <option value="installed">A font installed on this computer…</option>
                <option value="file">Load a font file (.ttf / .otf / .woff)…</option>
              </select>
            </Field>
            {s.fontSource === "installed" && (
              <Field label="Installed font name" htmlFor="fontName">
                <input
                  id="fontName"
                  type="text"
                  className={inputClass}
                  placeholder="e.g. Comic Sans MS"
                  value={s.fontName}
                  onChange={(e) => update({ fontName: e.target.value })}
                />
              </Field>
            )}
            {s.fontSource === "file" && (
              <Field label="Font file" htmlFor="fontFile">
                <input
                  id="fontFile"
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2"
                  className="w-full text-sm"
                  onChange={(e) => setFontFile(e.target.files?.[0] ?? null)}
                />
              </Field>
            )}
            <p
              className={cn(
                "rounded-md px-2 py-1.5 text-xs",
                fontStatus.error ? "bg-red-50 text-red-800" : "bg-secondary text-muted-foreground",
              )}
            >
              {fontStatus.message}
            </p>
          </Section>

          <div className="border-t border-border pt-3">
            <Button className="w-full" onClick={() => window.print()} disabled={!layout || fontPending || fontFailed}>
              Print / Save as PDF
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              Choose “Save as PDF” in the print dialog to get a file. Keep the scale at 100%.
            </p>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <p
            className={cn(
              "mb-3 text-center text-sm print:hidden",
              fontFailed ? "text-red-800" : "text-muted-foreground",
            )}
          >
            {fontFailed
              ? layout
                ? "Couldn’t load the selected font, so printing is off. The preview shows the last font that loaded. Reload the page to try again."
                : "Couldn’t load a font. Reload the page to try again."
              : !layout
                ? "Loading font…"
                : layout.lineCount === 0
                  ? "Pick some letters or add a word to get started."
                  : `${layout.lineCount} line${layout.lineCount === 1 ? "" : "s"} · ${layout.pages.length} page${layout.pages.length === 1 ? "" : "s"} · ${layout.rowsPerPage} rows per page`}
          </p>
          <div className="flex flex-col items-center gap-6 print:block">
            {layout?.pages.map((page, i) => <SheetPage key={i} page={page} />)}
          </div>
        </section>
      </div>
    </>
  );
}
