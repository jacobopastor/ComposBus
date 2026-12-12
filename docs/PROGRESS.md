# Development progress

Last updated: 11 December 2026

## Completed

- Created a responsive, mobile-first app shell with light/dark themes and English, Spanish and Galician interface resources.
- Added the Santiago map using MapLibre GL JS and OpenFreeMap Positron.
- Added stop search, selection, favourites, last-selected stop restoration and line badges.
- Connected a best-effort Santiago transport provider for stop catalogue and arrival predictions, with current and legacy endpoint fallbacks.
- Added local same-origin API proxies to the Windows/Python launcher and Node development server.
- Added the Buses (beta) line/direction controls and rough between-stop position estimates from adjacent arrival predictions.
- Added map markers for stops and estimated buses; estimates are explicitly distinguished from GPS positions.
- Kept arrival API responses out of the service-worker shell cache.
- Added `start-composbus.bat` to start the local server and open the page.

## Current limitations

- The upstream API is community-documented, not an operator-supported contract. Its live response, browser CORS, service limits and permission terms could not be verified from this execution environment.
- The STELA network is due to change on 15 December 2026. Legacy stop and route IDs may stop matching after the change.
- The Buses beta uses inference from arrival countdowns and ordered stop data; it is not GPS and can place a bus on the wrong segment.
- GitHub Pages cannot run the local API proxy. Direct browser requests may be blocked by CORS until a hosted proxy is arranged.
- Git initialization remains blocked by the workspace's read-only `.git` permission profile.

## Next

- Recheck stop IDs, route sequences, schedules, arrivals and service notices after the STELA transition.
- Validate browser CORS from the production origin and confirm reuse conditions and rate limits with the provider or Concello.
- Add official static schedule data from the published STELA route sheets.
- Recheck the beta estimator against observed buses and remove or adjust it if predictions cannot support useful estimates.
- Configure and verify GitHub Pages deployment.