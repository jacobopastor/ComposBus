export class ProviderNotVerifiedError extends Error {
  constructor(providerName) {
    super('The ' + providerName + ' provider has not been validated for this network.');
    this.name = 'ProviderNotVerifiedError';
    this.providerName = providerName;
  }
}

export class TransportProvider {
  constructor({ id, name, status = 'pending-validation' }) {
    this.id = id;
    this.name = name;
    this.status = status;
  }
  /**
   * Return normalized stops: { id, name, code?, latitude?, longitude?, lines?: [{ id, name }] }[].
   * Omit coordinates when the source has none; never substitute a guessed location.
   */
  async getStops() { throw new ProviderNotVerifiedError(this.name); }
  /**
   * Return { fetchedAt, arrivals } for one normalized stop ID. fetchedAt and arrivalAt
   * must be Unix milliseconds or ISO timestamps. Each arrival is
   * { lineId?, lineName?, destination?, arrivalAt, source: 'realtime'|'scheduled'|'unknown' }.
   * Honour options.signal and preserve whether a time is live or scheduled.
   */
  async getArrivals() { throw new ProviderNotVerifiedError(this.name); }
  /** Return ordered, normalized stop and geometry data for a route when verified. */
  async getRoute() { throw new ProviderNotVerifiedError(this.name); }
  /** Return explicitly sourced vehicle positions only; do not infer GPS from stop arrivals here. */
  async getVehiclePositions() { throw new ProviderNotVerifiedError(this.name); }
}

