export interface Country { code: string; name: string }

const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
/** Two-letter codes that are groupings, not countries. */
const SKIP = new Set(["EU", "EZ", "UN", "QO", "ZZ", "XA", "XB"]);
let cache: Country[] | null = null;

/** Every country by name, from the browser's own data, so the list matches what the API accepts. */
export function countries(): Country[] {
  if (cache) return cache;
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const list: Country[] = [];
  for (const a of letters) for (const b of letters) {
    const code = a + b;
    const name = regionNames.of(code);
    if (name && name !== code && !SKIP.has(code)) list.push({ code, name });
  }
  return (cache = list.sort((x, y) => x.name.localeCompare(y.name)));
}

export const countryName = (code: string) => regionNames.of(code) ?? code;
