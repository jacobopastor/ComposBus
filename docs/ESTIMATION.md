# Vehicle position estimation

Status: experimental prototype in the Buses (beta) tab.

## Current method

For a selected line and direction, the app requests arrival predictions for its ordered stops, with up to three requests in flight. It compares each pair of adjacent stop predictions. If the upstream countdown is later than the downstream countdown and the downstream estimate is within a rough segment travel window, it interpolates a marker between the two stop coordinates.

The interpolation uses a straight line between stops and an assumed urban speed of 300 metres per minute, clamped to 0.6–6 minutes per segment. It is not a street-route path or a measured bus speed.

## Known uncertainty

The endpoint does not expose a vehicle ID or GPS coordinate in the documented response. The first prediction at one stop may belong to a different bus than the first prediction at the next stop. The current heuristic cannot prove that the two times refer to the same vehicle, and can therefore miss a bus or place a marker on the wrong segment. The UI labels every point as an estimate and says it is not GPS.

If route order, coordinates or arrivals are missing, the app shows no position. It does not create simulated vehicles or fall back to schedule-only markers.

## Next validation

After the STELA transition, compare estimates with observed vehicle positions or operator data. Measure false segment associations, position error and prediction freshness. Keep the beta disabled or remove point markers if adjacent stop predictions do not support useful estimates.