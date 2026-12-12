# Transport data integration

Last reviewed: 11 December 2026

## Current implementation

The app now loads stop names, stop coordinates, line badges and arrival predictions from the Santiago service endpoints described in the community-maintained [TPGalicia API notes](https://tpgalicia.github.io/urban/santiago/). This is a best-effort integration, not an operator-supported API contract.

The local Windows launcher runs `scripts/serve.py`. Its same-origin proxy tries the community stop catalogue and Monbus-style service endpoints, then the legacy Maisbus endpoints. `scripts/serve.mjs` provides the same proxy when Node.js is used. On GitHub Pages, the app calls the remote endpoints directly; that requires browser CORS and may not work until a supported proxy is deployed.

The upstream URLs are not controlled by this project. The app displays a clear unavailable state if a source changes, blocks requests or returns data in an unexpected format. The app does not cache arrival responses as shell files.

## Endpoint order

| Data | First source | Fallback |
|---|---|---|
| Stops with coordinates and lines | `POST https://streleira.org/stops` with `{"nombre":""}` | `POST https://app.tussa.org/tussa/api/paradas` |
| Lines | `GET https://monbus.es/santiago/lines` | `GET https://app.tussa.org/tussa/api/lineas` |
| Arrival predictions | `GET https://monbus.es/santiago/rt/stops/{stopId}` | `GET https://app.tussa.org/tussa/api/paradas/{stopId}` |
| Directions | `GET https://monbus.es/santiago/lines/{lineId}/sentidos` | `GET https://app.tussa.org/tussa/api/lineas/{lineId}/trayectos` |
| Ordered route stops | `GET https://monbus.es/santiago/rutas/{routeId}/stops` | `GET https://app.tussa.org/tussa/api/trayectos/{routeId}/paradas` |

## What the app shows

- The Stops tab displays the fetched catalogue on the Santiago map. Search matches stop name, code, ID and line. Stop selection shows the available line labels and live arrival estimates; favourites and the last stop stay on this device.
- Arrival timestamps are normalized from the source's absolute time or minutes-to-arrival field. The UI refreshes every 20 seconds while visible and marks the result as real-time because it comes from the `/rt/stops/` endpoint.
- The Buses (beta) tab loads a selected line and direction, then compares predictions at consecutive route stops. It only marks a rough position when the countdowns suggest a bus is between those stops. The result is a segment estimate, not GPS, and can be wrong if predictions refer to different buses or if route data is stale.
- The app does not claim to receive official vehicle GPS. If the route sequence or enough arrival predictions are unavailable, it shows no estimates.

## Network transition and limits

The new STELA network is scheduled to begin service on 15 December 2026. Its official website publishes line pages, stop sequences, maps and timetable material, but the pages inspected do not document a public developer feed. Existing endpoint examples may still describe the legacy Maisbus network or identifiers, so stop IDs, route IDs, schedules and endpoint behavior need to be rechecked across the changeover.

No API reuse license, rate limit, authentication policy or long-term availability guarantee was confirmed. The browser's direct cross-origin access from GitHub Pages has not been verified. This integration is enabled for local development so the app can be used while those checks are resolved.

## Official static reference

STELA publishes details for linear routes 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 12; circular routes C1–C6 plus two night routes; and feeder routes 1A, 5A and 8A. Its route sheets contain stop order and service times. They are the reference for updating static route and schedule data after the transition.

## References

- [STELA official network site](https://stela.gal/)
- [TPGalicia API notes — current page](https://tpgalicia.github.io/urban/santiago/)
- [TPGalicia API notes — older Codeberg copy](https://tpgalicia.codeberg.page/urban/santiago/)
- [TUSSA / Maisbus](https://tussa.gal/es/maisbus)
- [OpenFreeMap terms](https://openfreemap.org/tos/)