# ComposBus

ComposBus is an independent, unofficial web application for Santiago de Compostela public transport. It is designed for GitHub Pages and mobile browsers.

The app loads Santiago stop locations and arrival estimates from community-documented transport endpoints. Search by stop, code or line, select a stop on the map, save favourites, and refresh arrivals.

**Cómo llegar** accepts GPS, addresses, local landmarks or map points. Platform names are grouped into geographic suggestions. The planner selects boarding and arrival stops automatically, showing up to three options first. **Info paradas** retains stop codes, map markers, favourites and arrivals.

Walking distances are straight-line estimates at 75 m/min. The bus estimate uses two minutes per stop. The map draws a schematic line through the stops. The search covers 1 km around the start and 500 m around the destination. For trips over 1 km without a direct option, the planner looks for one change at the same stop ID. The second bus wait is unknown. All options depend on service availability.

The first visit requires a network connection. The browser caches the stop and line catalogues and ordered routes, refreshing entries on access after 24 hours and discarding entries older than seven days on access. Background loading pauses when the page is hidden. Live arrivals are requested separately and never persisted.

Street searches use a local index adapted from the [Dirección General del Catastro INSPIRE AD dataset](https://www.catastro.hacienda.gob.es/webinspire/index.html) for Santiago de Compostela (15079). To rebuild, install pyproj and run `python scripts/build-addresses.py A.ES.SDGC.AD.15079.zip`. The app uses approximate locations for navigation. Street, stop and landmark queries run locally. Landmark positions use nearby addresses or stops.

Production: https://jacobopastor.github.io/ComposBus/ (main).

Run the offline regression suite with Node 24: `node --test tests/core.test.mjs`. No package install is required.

## Run locally

On Windows, double-click `start-composbus.bat`. It starts the local server if needed and opens the app in your browser.

On Windows, the launcher uses the included Python server when available. It also provides a same-origin proxy for the transport endpoints, which avoids browser CORS restrictions during local use. To start that server manually:

    python scripts/serve.py

Or use the included Node server:

    node scripts/serve.mjs

Then open http://localhost:5174.

## Deploy to GitHub Pages

1. Push the repository to GitHub.
2. Open the repository Settings, then Pages.
3. Select deployment from the main branch and root.
4. Wait for the Pages deployment and open the repository URL.

The app uses relative paths and supports a repository subpath. Expected address: https://jacobopastor.github.io/ComposBus/.

## Data status

The local proxy uses community-documented endpoints with TUSSA first. The API contract, post-transition identifiers, rate limits and data-reuse terms are not confirmed. GitHub Pages calls the endpoints directly and may need a hosted proxy if browser CORS blocks them. See docs/API.md.

## Third-party services

- MapLibre GL JS renders the interactive map.
- OpenFreeMap provides the vector map style and tiles; OpenStreetMap and OpenMapTiles attribution is shown by the map style.
- GitHub Pages can host the static application.

The map requires an internet connection. The app does not download map regions for offline use.

## Project documentation

- docs/API.md — source investigation and validation steps.
- docs/ARCHITECTURE.md — modules, data flow and caching.
- docs/DESIGN.md — visual direction and tokens.
- docs/ESTIMATION.md — vehicle-position estimator requirements.
- docs/PROGRESS.md — completed work, phase, blockers and next steps.

## Unofficial service

ComposBus is an independent project. It is not affiliated with TUSSA, STELA, Monbus or the Concello de Santiago de Compostela.

