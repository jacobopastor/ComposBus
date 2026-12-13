const SUPPORTED_LOCALES = ['es', 'gl', 'en'];

export async function loadLocale(preferredLanguage) {
  const requested = String(preferredLanguage || 'es').slice(0, 2).toLowerCase();
  const locale = SUPPORTED_LOCALES.includes(requested) ? requested : 'es';
  const messages = {};
  await Promise.all(SUPPORTED_LOCALES.map(async code => {
    try {
      const response = await fetch(new URL('../locales/' + code + '.json', import.meta.url));
      if (response.ok) messages[code] = await response.json();
    } catch { messages[code] = {}; }
  }));
  let activeLocale = locale;
  const translate = key => messages[activeLocale]?.[key] || messages.es?.[key] || key;
  const setLocale = code => {
    if (!SUPPORTED_LOCALES.includes(code)) return activeLocale;
    activeLocale = code;
    document.documentElement.lang = code;
    return activeLocale;
  };
  setLocale(locale);
  return { locale, translate, setLocale };
}

export function applyTranslations(translate) {
  const locate = document.getElementById('locate-button');
  locate.title = translate('trip.gps');
  locate.setAttribute('aria-label', locate.title);
  locate.setAttribute('aria-description', translate('info.gps'));
  document.querySelectorAll('[data-i18n]').forEach(element => { element.textContent = translate(element.dataset.i18n); });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(element => { element.placeholder = translate(element.dataset.i18nPlaceholder); });
  document.querySelectorAll('[data-i18n-title]').forEach(element => { element.title = translate(element.dataset.i18nTitle); });
}

