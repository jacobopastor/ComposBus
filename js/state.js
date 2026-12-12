export const state = {
  activeTab: 'stops', stops: [], translate: key => key, localeLoader: null,
  locale: 'es', provider: null, selectedStop: null,
  arrivalController: null, arrivalTimer: null, arrivalRequest: 0, catalogueFailed: false,
  betaInitialized: false, betaLines: [], betaDirections: [], betaController: null,
  betaRequest: 0, betaTimer: null
};

export function message(key, values = {}) {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll('{' + name + '}', String(value)), state.translate(key));
}
