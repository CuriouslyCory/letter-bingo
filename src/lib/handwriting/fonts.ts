import { cssString, isFontAvailable } from "./glyphs";

/** Fonts shipped in /public/fonts (both SIL Open Font License). */
export const BUILTIN_FONTS = {
  patrick: { label: "Patrick Hand", family: "LB Patrick Hand", url: "/fonts/PatrickHand-Regular.ttf" },
  annie: {
    label: "Annie Use Your Telescope",
    family: "LB Annie Use Your Telescope",
    url: "/fonts/AnnieUseYourTelescope-Regular.ttf",
  },
} as const;

export type BuiltinFontKey = keyof typeof BUILTIN_FONTS;

const loading = new Map<string, Promise<string>>();
let userFontSeq = 0;

/** Load a bundled font; resolves to the CSS family name to use. */
export function loadBuiltinFont(key: BuiltinFontKey): Promise<string> {
  const font = BUILTIN_FONTS[key];
  let promise = loading.get(font.family);
  if (!promise) {
    const face = new FontFace(font.family, `url(${font.url})`);
    promise = face.load().then((loaded) => {
      document.fonts.add(loaded);
      return font.family;
    });
    // forget failed loads so a later attempt can retry
    void promise.catch(() => loading.delete(font.family));
    loading.set(font.family, promise);
  }
  return promise;
}

/** Use a font installed on this computer; resolves to null if it can't be found. */
export async function loadInstalledFont(name: string): Promise<string | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;
  if (isFontAvailable(trimmed)) return trimmed;
  // Some browsers only expose installed fonts through local(), using full or PostScript names
  const ps = trimmed.replace(/\s+/g, "");
  const family = `LB Local ${++userFontSeq}`;
  try {
    const face = new FontFace(
      family,
      [trimmed, `${trimmed} Regular`, `${ps}-Regular`, ps].map((n) => `local(${cssString(n)})`).join(", "),
    );
    document.fonts.add(await face.load());
    return family;
  } catch {
    return null;
  }
}

/** Load a .ttf / .otf / .woff file chosen by the user. Throws if it isn't a font. */
export async function loadFontFile(file: File): Promise<string> {
  const family = `LB Upload ${++userFontSeq}`;
  const face = new FontFace(family, await file.arrayBuffer());
  document.fonts.add(await face.load());
  return family;
}
