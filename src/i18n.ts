// One UI language per extension host. Stored diagnostics, Lean identifiers and
// workspace memory always use the same keys regardless of the UI language.
export const languages = ['auto', 'zh-CN', 'en'] as const;
export type LanguageSetting = typeof languages[number];
export type Locale = Exclude<LanguageSetting, 'auto'>;
let active: Locale = 'zh-CN';

export function resolveLanguage(setting: unknown, host = 'zh-CN'): Locale {
  if (setting === 'zh-CN' || setting === 'en') return setting;
  return /^zh(?:[-_]|$)/i.test(host) ? 'zh-CN' : 'en';
}
export function setLanguage(locale: Locale) { active = locale; }
export function locale() { return active; }
export function english() { return active === 'en'; }
export function t(zh: string, en: string): string { return english() ? en : zh; }
export function count(n: number, noun: string) { return n + ' ' + (n === 1 ? noun : noun === 'diagnosis' ? 'diagnoses' : noun+'s'); }
