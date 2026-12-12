# ComposBus architecture

Static HTML, CSS and native ES modules. No bundling or application backend is required on Pages.

- app.js connects tabs, search, favourites, theme and startup. state.js holds shared UI state. Map loading runs alongside the catalogue.
- map.js reuses the stop markers between tabs. CSS hides them in the bus view. GPS and boarding indicators are separate markers. Location is only requested on a user action and is never persisted.
- stops.js stores favourite IDs and the last stop. i18n.js loads Spanish, Galician and English. The initial theme follows the device and manual changes apply to the current session.
- arrivals.js renders expandable predictions, checks freshness and refreshes the selected stop every 20 seconds while visible.
- trip.js ranks direct trips within 1 km. It checks up to eight boarding stops, using 75 m/min walking speed and two minutes per remaining stop for ranking. These are heuristics, not street directions. Ambiguous options omit times.
- routes.js resolves direction names and distinct paths, including repeated destinations. location.js computes great-circle distance. buses.js requires matching predictions on both ends of a segment. Both planner and estimator refresh every minute while visible. pool.js limits each batch to three workers.
- api/registry.js selects Santiago in best-effort mode. api/cache.js shares in-flight requests and cancels the underlying fetch when its last subscriber leaves. Predictions expire after 12 seconds and lines and routes after 15 minutes. The stop catalogue lives for the page session.
- sw.js allows only listed static resources, including modules under js/api. It revalidates online and falls back to local copies on network failure. Map tiles, remote scripts and transport data require connectivity. A new controlling worker triggers a reload prompt on an already controlled page. Add new assets to APP_SHELL.
- scripts/upstreams.json defines destinations for both loopback proxies. The browser uses its own direct URLs on Pages. Keep these aligned with the content policy in index.html.
