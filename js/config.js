export const APP_CONFIG = Object.freeze({
  appName: 'ComposBus',
  city: { name: 'Santiago de Compostela', center: [-8.5449, 42.8782], zoom: 13 },
  map: { styleUrl: 'https://tiles.openfreemap.org/styles/positron', minZoom: 10, maxZoom: 19 },
  data: { updateIntervalMs: 20000, maxConcurrentRequests: 3, precedingStops: 5 },
  activeProvider: 'santiago'
});

