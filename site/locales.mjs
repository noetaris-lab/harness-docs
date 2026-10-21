// i18n locale registry. Rewritten wholesale by wiki-translate when a locale
// is added — do not hand-edit if using that workflow.
//
// `root` is Starlight's reserved key for the default locale: its pages keep
// their existing unprefixed paths, so turning on i18n never moves anything.
export const defaultLocale = 'root';
export const locales = {
  root: { label: 'English', lang: 'en' },
};
