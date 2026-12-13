import {distanceMeters} from './location.js';

function stopLineMatch(arrival, line) {
  const expected = [line?.providerId, line?.id, line?.name].filter(Boolean).map(value => String(value).trim().toLocaleLowerCase());
  if (!expected.length) return false;
  const candidates = [arrival.lineId, arrival.lineName].map(value => String(value || '').trim().toLocaleLowerCase());
  return candidates.some(value => expected.some(id => value === id || value.startsWith(id + ' ') || value.startsWith(id + '·')));
}

export function estimatePositions(stops, stopArrivals, line) {
  const now = Date.now();
  const positions = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const first = stops[index];
    const second = stops[index + 1];
    if (![first.latitude, first.longitude, second.latitude, second.longitude].every(Number.isFinite)) continue;
    const firstArrival = (stopArrivals[index] || []).find(item => stopLineMatch(item, line));
    const secondArrival = (stopArrivals[index + 1] || []).find(item => stopLineMatch(item, line));
    if (!firstArrival || !secondArrival) continue;
    const firstEta = (firstArrival.arrivalAt - now) / 60_000;
    const secondEta = (secondArrival.arrivalAt - now) / 60_000;
    const segmentMinutes = Math.max(0.6, Math.min(6, distanceMeters(first, second) / 300));

    // A bus may have passed the first stop while its next-stop prediction is still
    // visible. The time to the second stop then gives a rough position in this segment.
    if (secondEta < -0.5 || secondEta > segmentMinutes + 0.6 || firstEta <= secondEta + 0.75) continue;
    const fraction = Math.max(0.08, Math.min(0.92, 1 - Math.max(0, secondEta) / segmentMinutes));
    positions.push({
      id: `${line.id}-${index}`, lineName: line.id,
      destination: second.name,
      latitude: first.latitude + (second.latitude - first.latitude) * fraction,
      longitude: first.longitude + (second.longitude - first.longitude) * fraction,
      fromStop: first.name, toStop: second.name, etaMinutes: Math.max(0, secondEta)
    });
  }
  return positions;
}
