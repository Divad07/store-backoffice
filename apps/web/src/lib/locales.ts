/**
 * The formats customers' emails and printed papers can follow (Settings → Languages). The same list as LOCALES in the API's
 * store-settings.ts, which checks it. A format changes how dates, numbers and money are written, not the language of the words.
 */
export const LOCALES = [
  "en-US", "en-GB", "en-CA", "en-AU", "en-NZ", "en-IE", "en-IN", "en-PH", "en-SG", "en-ZA",
  "es-ES", "es-MX", "fr-FR", "fr-CA", "de-DE", "de-CH", "it-IT", "nl-NL", "pt-PT", "pt-BR",
  "sv-SE", "da-DK", "nb-NO", "fi-FI", "pl-PL", "cs-CZ", "ja-JP", "ko-KR", "zh-CN", "zh-TW",
] as const;

const languages = new Intl.DisplayNames(["en"], { type: "language" });
const regions = new Intl.DisplayNames(["en"], { type: "region" });

/** "English (United States)", "German (Switzerland)". */
export function localeName(locale: string) {
  const [language, region] = locale.split("-");
  return `${languages.of(language!) ?? language} (${regions.of(region!) ?? region})`;
}
