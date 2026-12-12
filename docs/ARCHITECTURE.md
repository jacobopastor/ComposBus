# Architecture

## Current structure

ComposBus is a static, no-build web app. HTML, CSS and native ES modules are served directly from GitHub Pages.

- `js/app.js` owns startup, tabs, stop search and selection, local favourites, arrival display and refresh, theme, language and geolocation actions.
- `js/api/` defines the transport-provider boundary. Providers are disabled until verified.
- `js/stops.js` contains local stop search and preference persistence helpers for favourites and the last selected stop.
- `js/map.js` owns the MapLibre map and stop markers.
- `js/i18n.js` loads English, Spanish and Galician dictionaries from `locales/`.
- `css/tokens.css` contains shared design tokens; `css/mobile.css` contains small-screen layout rules.
- `sw.js` caches the local application shell only. It does not cache external map tiles or live transport responses.

## Data flow

The UI asks the provider registry for an active provider. The registry returns no provider until APP_CONFIG.activeProvider points to a provider whose status is verified. UI screens then stay in a clear pending state. Provider-specific responses will be normalized before they reach map or arrival components.

Provider adapters must own network request details, schema validation, timeout and retry rules. UI modules must not know provider URLs or response field names.

The UI expects normalized stops (`id`, `name`, optional `code`, coordinates and line labels) and arrivals (`fetchedAt`, `arrivalAt`, line, destination and source). Timestamps are Unix milliseconds or ISO values. The arrival view clears data older than 90 seconds and distinguishes real-time from scheduled predictions. Requests receive an abort signal; the UI refreshes every 20 seconds while visible. These are provisional display defaults, not operator-approved feed limits.

## Hosting and paths

All local resources use relative paths. The service worker derives its URL and scope from the app module location, allowing the site to run under a GitHub Pages repository subpath.

MapLibre GL JS is loaded as a pinned browser ES module from UNPKG. The map style and vector tiles come from OpenFreeMap's public instance. If either external service is unavailable, the rest of the interface remains usable and the map shows a readable fallback.

## Caching

The service worker caches static same-origin files for shell startup. It does not cache map tiles, arrival predictions or location. Do not add broad tile caching or background tile downloads.

Favourites, language and theme are stored locally. Geolocation is requested only after the user presses the location button and is not retained.

## Deferred decisions

- The post-transition transport provider and endpoint contract.
- Direct browser access versus a restricted proxy.
- Whether a supported vehicle-position feed exists.
- Storage and confidence model for the experimental estimator.
- A production tile provider if OpenFreeMap availability or terms change.

