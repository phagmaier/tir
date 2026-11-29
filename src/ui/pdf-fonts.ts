/**
 * The script's font files, which the PDF embeds (`src/core/pdf.ts`): Courier
 * Prime's four faces and its Cyrillic's, the files the editor's
 * `@font-face` rules load, fetched from the page's own origin.
 */
import type { FontFace, FontFamily, PdfFonts } from "../core/pdf.ts";
import bold from "./fonts/CourierPrime-Bold.ttf?url";
import boldItalic from "./fonts/CourierPrime-BoldItalic.ttf?url";
import italic from "./fonts/CourierPrime-Italic.ttf?url";
import regular from "./fonts/CourierPrime-Regular.ttf?url";
import cyrillicBold from "./fonts/CourierPrimeCyrillic-Bold.ttf?url";
import cyrillicBoldItalic from "./fonts/CourierPrimeCyrillic-BoldItalic.ttf?url";
import cyrillicItalic from "./fonts/CourierPrimeCyrillic-Italic.ttf?url";
import cyrillicRegular from "./fonts/CourierPrimeCyrillic-Regular.ttf?url";

const FILES: Readonly<Record<FontFamily, Readonly<Record<FontFace, string>>>> = {
  courierPrime: { regular, bold, italic, boldItalic },
  cyrillic: {
    regular: cyrillicRegular,
    bold: cyrillicBold,
    italic: cyrillicItalic,
    boldItalic: cyrillicBoldItalic,
  },
};

export async function scriptFonts(): Promise<PdfFonts> {
  const load = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Courier Prime could not be loaded (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const family = async (files: Readonly<Record<FontFace, string>>) => {
    const faces = Object.keys(files) as FontFace[];
    const bytes = await Promise.all(faces.map((face) => load(files[face])));
    return Object.fromEntries(faces.map((face, i) => [face, bytes[i]])) as Record<
      FontFace,
      Uint8Array
    >;
  };
  const [courierPrime, cyrillic] = await Promise.all([
    family(FILES.courierPrime),
    family(FILES.cyrillic),
  ]);
  return { courierPrime, cyrillic };
}
