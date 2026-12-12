# Development status

Stable baseline v1.0.0 at 5f41bd7. Pages serves main. The optimization branch is pending user review before integration.

Verification on 12 December 2026:

- Local Node and Python servers returned the catalogue, lines, line 5 and stop 48. Internal Git and script files returned 404.
- Tested viewport widths 320, 360, 375, 390, 430, 768, 844 (landscape) and 1366 in the integrated browser. Checked document width and navigation, light and dark styling, three languages, saved favourites, search and expanded arrivals.
- Checked L5 in both directions (37 and 31 stops). With origin 048 and destination 050, boarding at 063 showed six intermediate stops and both indicators 806 m apart.
- Before release: check Safari and Android on physical devices, GPS permission flows, installation and offline recovery. Verify direct production-origin transport access again after integration. No battery measurements or ground-truth vehicle positions are available.
