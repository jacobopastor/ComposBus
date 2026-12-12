# Transport data

The Santiago adapter uses community-documented services. No operator contract, quotas or long-term availability have been confirmed. Verify identifiers after network changes. Pages requires browser CORS. Local development uses a same-origin proxy first.

| Local GET | TUSSA primary path under https://app.tussa.org/tussa/api | Alternative |
|---|---|---|
| /api/stops | POST /paradas with an empty nombre | streleira.org/stops |
| /api/lines | GET /lineas | monbus.es/santiago/lines |
| /api/line/{id} | GET /lineas/{id} | none |
| /api/arrivals/{id} | GET /paradas/{id} | monbus.es/santiago/rt/stops/{id} |

Use trayectos[].paradas from the line detail for travel order. The directory of stops for a trayecto can be alphabetical. Do not infer the destination from the last item in that directory.

Absolute times use Europe/Madrid. Relative minutes are a fallback. Only explicit source metadata earns a scheduled or real-time label. Predictions do not provide vehicle GPS. Each browser attempt has a ten-second timeout. Development proxies use eight-second upstream timeouts and an 8 MiB response limit.

## References

- [STELA official network site](https://stela.gal/)
- [TPGalicia API notes — current page](https://tpgalicia.github.io/urban/santiago/)
- [TPGalicia API notes — older Codeberg copy](https://tpgalicia.codeberg.page/urban/santiago/)
- [TUSSA / Maisbus](https://tussa.gal/es/maisbus)
- [OpenFreeMap terms](https://openfreemap.org/tos/)